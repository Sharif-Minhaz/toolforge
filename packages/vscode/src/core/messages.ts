import { z } from "zod";

import { PERMISSION_KEYS, PROTECT_ALGORITHMS } from "@/modules/protect-pdf/types";

import type { Control } from "./controls";
import { HOSTED_SERVICES } from "./hosted-services";
import type { OutputPlan } from "./output";
import { STUDIO_KINDS } from "./studios";

/**
 * The only way the Workbench and the extension host talk, validated on both
 * sides. The webview never runs a tool and never touches the editor: it asks, the
 * host does, and the answer comes back as one of these.
 */

/** A hard ceiling on what a webview may hand the host, as the arguments of one call. */
export const MAX_ARGUMENT_BYTES = 2_500_000;

/** The most a page may hand over to be saved: about 40 MB of file. */
export const MAX_FILE_BASE64 = 55_000_000;

const baseControl = {
    key: z.string().max(80),
    label: z.string().max(120),
    // Wide on purpose: a schema description is prose the host wrote, and one over the ceiling
    // would fail the whole `init` and leave the Workbench blank.
    description: z.string().max(4000),
    required: z.boolean(),
};

const controlSchema: z.ZodType<Control> = z.discriminatedUnion("kind", [
    z.object({
        ...baseControl,
        kind: z.literal("text"),
        multiline: z.boolean(),
        maxLength: z.number().nullable(),
        defaultValue: z.string().nullable(),
    }),
    z.object({
        ...baseControl,
        kind: z.literal("number"),
        integer: z.boolean(),
        min: z.number().nullable(),
        max: z.number().nullable(),
        defaultValue: z.number().nullable(),
    }),
    z.object({ ...baseControl, kind: z.literal("boolean"), defaultValue: z.boolean().nullable() }),
    z.object({
        ...baseControl,
        kind: z.literal("choice"),
        options: z.array(z.string()),
        defaultValue: z.string().nullable(),
    }),
    z.object({ ...baseControl, kind: z.literal("json"), defaultValue: z.unknown() }),
]);

export const operationViewSchema = z.object({
    name: z.string(),
    title: z.string(),
    description: z.string(),
    kind: z.enum(["offline", "network"]),
    mode: z.enum(["live", "press"]),
    primaryKey: z.string().nullable(),
    inputLanguage: z.string(),
    outputLanguage: z.string(),
    controls: z.array(controlSchema),
});

export type OperationView = z.infer<typeof operationViewSchema>;

export const toolViewSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    href: z.string(),
    category: z.string(),
    tier: z.enum(["local", "online", "signIn", "opensSite"]),
    icon: z.string(),
    studio: z.enum(STUDIO_KINDS).nullable(),
    operations: z.array(operationViewSchema),
});

export type ToolView = z.infer<typeof toolViewSchema>;

export const wireResultSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("text"),
        text: z.string(),
        parts: z.array(z.object({ label: z.string(), text: z.string() })),
        language: z.string(),
        summary: z.string(),
    }),
    z.object({
        kind: z.literal("file"),
        filename: z.string(),
        mime: z.string(),
        size: z.number(),
        summary: z.string(),
        // Something to show once beside the file, such as an owner password that was chosen for the reader.
        note: z.string().optional(),
    }),
    z.object({ kind: z.literal("refusal"), reason: z.string(), summary: z.string() }),
]);

export type WireResult = z.infer<typeof wireResultSchema>;

export const DELIVER_ACTIONS = ["copy", "insert", "replace", "newDocument", "save"] as const;

export type DeliverAction = (typeof DELIVER_ACTIONS)[number];

const linkItemSchema = z.object({
    slug: z.string(),
    shortUrl: z.string(),
    target: z.string(),
    hasPassword: z.boolean(),
    startsAt: z.string().nullable(),
    expiresAt: z.string().nullable(),
    scans: z.number(),
    createdAt: z.string(),
});

/** Webview → host. */
export const webviewMessageSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("ready") }),
    z.object({
        type: z.literal("run"),
        requestId: z.number().int().nonnegative(),
        operation: z.string().max(120),
        args: z
            .record(z.string(), z.unknown())
            .refine((args) => JSON.stringify(args).length <= MAX_ARGUMENT_BYTES, {
                message: "arguments too large",
            }),
    }),
    z.object({ type: z.literal("useSelection"), requestId: z.number().int().nonnegative() }),
    z.object({
        type: z.literal("deliver"),
        requestId: z.number().int().nonnegative(),
        action: z.enum(DELIVER_ACTIONS),
        // Which labelled piece of the answer, or the whole answer when absent.
        part: z.number().int().nonnegative().optional(),
    }),
    z.object({
        type: z.literal("saveFile"),
        filename: z.string().max(200),
        // Base64 of a file the page made itself (an image from the canvas), the one place
        // bytes cross from the page to the host.
        base64: z.string().max(MAX_FILE_BASE64),
    }),
    z.object({
        type: z.literal("saveFiles"),
        // Several files made together (tiles, a favicon pack): one folder is chosen, not many dialogs.
        files: z
            .array(
                z.object({
                    filename: z.string().max(200),
                    base64: z.string().max(MAX_FILE_BASE64),
                }),
            )
            .max(64),
    }),
    z.object({
        type: z.literal("protectPdf"),
        requestId: z.number().int().nonnegative(),
        filename: z.string().max(200),
        // The one place a whole document crosses from the page: 50 MB of PDF, as base64.
        pdfBase64: z.string().max(70_000_000),
        currentPassword: z.string().max(400).nullable(),
        password: z.string().max(400),
        algorithm: z.enum(PROTECT_ALGORITHMS),
        restrict: z.boolean(),
        ownerPassword: z.string().max(400).nullable(),
        permissions: z.object(Object.fromEntries(PERMISSION_KEYS.map((key) => [key, z.boolean()]))),
    }),
    z.object({ type: z.literal("copyText"), text: z.string().max(100_000) }),
    z.object({ type: z.literal("favourite"), toolId: z.string().max(80), on: z.boolean() }),
    z.object({ type: z.literal("opened"), toolId: z.string().max(80) }),
    z.object({ type: z.literal("openSite"), toolId: z.string().max(80) }),
    z.object({ type: z.literal("openInEditor"), toolId: z.string().max(80).nullable() }),
    /**
     * Opens a tool that must reach a remote host in a tab of its own, the only kind of page
     * allowed to. What the tab may reach is the host's decision, from the tool.
     */
    z.object({ type: z.literal("openRemoteTab"), toolId: z.string().max(80) }),
    /** The hosted JSON and GraphQL servers. The host owns the secrets; the page never sees one. */
    z.object({
        type: z.literal("hosted"),
        requestId: z.number().int().nonnegative(),
        service: z.enum(HOSTED_SERVICES),
        action: z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("list") }),
            z.object({
                kind: z.literal("create"),
                name: z.string().max(240),
                key: z.string().max(64),
                // Bounded generously: the server owns the real limit and says why, with a line number.
                document: z.string().max(2_100_000),
                access: z.enum(["OPEN", "PRIVATE"]),
            }),
            z.object({ kind: z.literal("remove"), serverId: z.string().max(80) }),
            z.object({ kind: z.literal("rotate"), serverId: z.string().max(80) }),
        ]),
    }),
    z.object({
        type: z.literal("links"),
        requestId: z.number().int().nonnegative(),
        action: z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("list") }),
            z.object({
                kind: z.literal("create"),
                target: z.string().max(2100),
                alias: z.string().max(80).nullable(),
                password: z.string().max(128).nullable(),
                expiresAt: z.iso.datetime().nullable(),
            }),
            z.object({
                kind: z.literal("update"),
                slug: z.string().max(80),
                target: z.string().max(2100),
            }),
        ]),
    }),
    z.object({ type: z.literal("openUrl"), url: z.string().max(400) }),
    /** My IP: asks the host to fetch the address ToolForge sees. */
    z.object({ type: z.literal("lookupIp"), requestId: z.number().int().nonnegative() }),
    z.object({ type: z.literal("openCover"), custom: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
    z.object({ type: z.literal("closeCover") }),
    /** The job page is listening; the host sends its first picture only after this. */
    z.object({ type: z.literal("jobReady") }),
    z.object({
        type: z.literal("jobDone"),
        id: z.number().int().nonnegative(),
        base64: z.string().max(MAX_FILE_BASE64),
        mime: z.string().max(40),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
    }),
    z.object({
        type: z.literal("jobFailed"),
        id: z.number().int().nonnegative(),
        reason: z.string().max(60),
    }),
]);

export type WebviewMessage = z.infer<typeof webviewMessageSchema>;

/** Host → webview. */
export const hostMessageSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("init"),
        language: z.enum(["en", "bn"]),
        tools: z.array(toolViewSchema),
        categories: z.array(z.object({ id: z.string(), name: z.string() })),
        icons: z.record(z.string(), z.string()),
        favourites: z.array(z.string()),
        recent: z.array(z.string()),
        openToolId: z.string().nullable(),
        hasSelection: z.boolean(),
        /** A page opened only to cover the screen in colour: it shows nothing else. */
        cover: z.object({ custom: z.string() }).nullable(),
        /** A page opened only to do picture work for the Explorer menu: it shows progress and nothing else. */
        job: z.boolean(),
        /** This page may fetch a model and run WebAssembly (see `buildContentSecurityPolicy`). */
        models: z.boolean(),
    }),
    z.object({
        type: z.literal("outcome"),
        requestId: z.number().int().nonnegative(),
        result: wireResultSchema,
    }),
    z.object({
        type: z.literal("selection"),
        requestId: z.number().int().nonnegative(),
        text: z.string().nullable(),
    }),
    z.object({
        type: z.literal("lists"),
        favourites: z.array(z.string()),
        recent: z.array(z.string()),
    }),
    z.object({
        type: z.literal("command"),
        name: z.enum(["home", "clear"]),
    }),
    z.object({ type: z.literal("openTool"), toolId: z.string() }),
    /** The tool list again, when something about it changed (a sign-in came or went). */
    z.object({ type: z.literal("tools"), tools: z.array(toolViewSchema) }),
    z.object({
        type: z.literal("hostedResult"),
        requestId: z.number().int().nonnegative(),
        outcome: z.discriminatedUnion("ok", [
            z.object({
                ok: z.literal(true),
                servers: z.array(
                    z.object({
                        id: z.string(),
                        key: z.string(),
                        name: z.string(),
                        isPaused: z.boolean(),
                        access: z.enum(["OPEN", "PRIVATE"]),
                        hasAccessToken: z.boolean(),
                        shapeCount: z.number(),
                        recordCount: z.number(),
                        createdAt: z.string(),
                        url: z.string(),
                    }),
                ),
                recoveryKey: z.string().nullable(),
                accessToken: z.string().nullable(),
            }),
            z.object({
                ok: z.literal(false),
                reason: z.string().max(60),
                summary: z.string(),
                line: z.number().optional(),
                column: z.number().optional(),
            }),
        ]),
    }),
    z.object({
        type: z.literal("linksResult"),
        requestId: z.number().int().nonnegative(),
        outcome: z.discriminatedUnion("ok", [
            z.object({
                ok: z.literal(true),
                created: linkItemSchema.nullable(),
                links: z.array(linkItemSchema),
            }),
            z.object({ ok: z.literal(false), reason: z.string().max(60), summary: z.string() }),
        ]),
    }),
    z.object({
        type: z.literal("ipResult"),
        requestId: z.number().int().nonnegative(),
        answer: z.discriminatedUnion("ok", [
            z.object({
                ok: z.literal(true),
                rows: z.array(z.object({ field: z.string().max(80), value: z.string().max(2000) })),
            }),
            z.object({ ok: z.literal(false), reason: z.string().max(60), summary: z.string() }),
        ]),
    }),
    z.object({
        type: z.literal("job"),
        id: z.number().int().nonnegative(),
        name: z.string().max(260),
        mime: z.string().max(40),
        base64: z.string().max(MAX_FILE_BASE64),
        /** Position in the batch, for the progress line. */
        index: z.number().int().nonnegative(),
        count: z.number().int().positive(),
        work: z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("compress") }),
            z.object({ kind: z.literal("convert"), format: z.enum(["png", "jpeg", "webp"]) }),
            z.object({
                kind: z.literal("resize"),
                width: z.number().int().positive().nullable(),
                percent: z.number().int().min(1).max(99).nullable(),
            }),
        ]),
    }),
]);

export type HostMessage = z.infer<typeof hostMessageSchema>;

export function parseWebviewMessage(raw: unknown): WebviewMessage | null {
    const parsed = webviewMessageSchema.safeParse(raw);

    return parsed.success ? parsed.data : null;
}

export function parseHostMessage(raw: unknown): HostMessage | null {
    const parsed = hostMessageSchema.safeParse(raw);

    return parsed.success ? parsed.data : null;
}

/** A plan without its bytes, which never cross to the webview. */
export function toWire(plan: OutputPlan): WireResult {
    if (plan.kind === "file") {
        return {
            kind: "file",
            filename: plan.filename,
            mime: plan.mime,
            size: plan.bytes.byteLength,
            summary: plan.summary,
            ...(plan.note === undefined ? {} : { note: plan.note }),
        };
    }

    return plan.kind === "text" ? { ...plan, parts: [...plan.parts] } : plan;
}
