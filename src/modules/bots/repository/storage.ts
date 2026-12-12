import "server-only";

import { prisma } from "@/lib/prisma";
import { describeError, logEvent } from "@/modules/observability/domain/logger";

import { isBotLanguage, type BotLanguage } from "../domain/chrome";
import type { BotPlatform } from "../domain/limits";
import { DEFAULT_DELETE_SECONDS, SWEEP_BATCH, isDeleteDelay, planSweep } from "../domain/sweep";
import type { PersonSettings } from "../domain/telegram-handler";

/**
 * Everything the bots keep, and the only file that touches Prisma for them
 * (CLAUDE.md rule 2). Two small tables: what a person set in `/settings`, and
 * the Telegram messages promised to be deleted later.
 *
 * Both fail soft, on purpose — a person who cannot be read gets the defaults,
 * and a deletion that cannot be written means a secret that stays until the
 * person presses Delete. That is the opposite of the limiters, and it is right:
 * these hold a preference and a courtesy, not a budget.
 */

export async function readSettings(platform: BotPlatform, userId: string): Promise<PersonSettings> {
    try {
        const row = await prisma.botUserSetting.findUnique({
            where: { platform_userId: { platform, userId } },
        });

        return {
            language: row?.language ?? null,
            deleteAfterSeconds:
                row !== null && isDeleteDelay(row.deleteAfterSeconds)
                    ? row.deleteAfterSeconds
                    : DEFAULT_DELETE_SECONDS,
        };
    } catch (error) {
        logEvent("warn", "bots.settings_read_failed", { error: describeError(error) });

        return { language: null, deleteAfterSeconds: DEFAULT_DELETE_SECONDS };
    }
}

export async function writeSettings(
    platform: BotPlatform,
    userId: string,
    patch: { language?: BotLanguage; deleteAfterSeconds?: number },
): Promise<void> {
    const language =
        patch.language !== undefined && isBotLanguage(patch.language) ? patch.language : undefined;
    const delay =
        patch.deleteAfterSeconds !== undefined && isDeleteDelay(patch.deleteAfterSeconds)
            ? patch.deleteAfterSeconds
            : undefined;

    if (language === undefined && delay === undefined) {
        return;
    }

    try {
        await prisma.botUserSetting.upsert({
            where: { platform_userId: { platform, userId } },
            create: {
                platform,
                userId,
                language: language ?? null,
                deleteAfterSeconds: delay ?? DEFAULT_DELETE_SECONDS,
            },
            update: {
                ...(language === undefined ? {} : { language }),
                ...(delay === undefined ? {} : { deleteAfterSeconds: delay }),
            },
        });
    } catch (error) {
        logEvent("warn", "bots.settings_write_failed", { error: describeError(error) });
    }
}

export async function scheduleDeletion(
    chatId: number,
    messageId: number,
    afterSeconds: number,
    now = new Date(),
): Promise<void> {
    await prisma.botScheduledDeletion.create({
        data: {
            chatId: String(chatId),
            messageId,
            dueAt: new Date(now.getTime() + afterSeconds * 1000),
        },
    });
}

export type DeleteMessage = (chatId: number, messageId: number) => Promise<void>;

/**
 * Carries out what is due, within a small batch, and removes the rows either
 * way: one that was deleted is done, and one past Telegram's 48-hour window can
 * never succeed and would otherwise be retried for ever.
 */
export async function sweepDeletions(
    deleteMessage: DeleteMessage,
    now = new Date(),
): Promise<{ deleted: number; expired: number }> {
    const rows = await prisma.botScheduledDeletion.findMany({
        where: { dueAt: { lte: now } },
        orderBy: { dueAt: "asc" },
        take: SWEEP_BATCH * 2,
    });
    const plan = planSweep(rows, now);
    let deleted = 0;

    for (const row of plan.attempt) {
        try {
            await deleteMessage(Number(row.chatId), row.messageId);
            deleted += 1;
        } catch (error) {
            logEvent("warn", "bots.delete_failed", { error: describeError(error) });
        }
    }

    const finished = [...plan.attempt, ...plan.expired].map((row) => row.id);

    if (finished.length > 0) {
        await prisma.botScheduledDeletion.deleteMany({ where: { id: { in: finished } } });
    }

    return { deleted, expired: plan.expired.length };
}
