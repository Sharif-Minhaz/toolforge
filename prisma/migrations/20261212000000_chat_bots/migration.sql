-- The chat bots (Telegram, Discord). Two small tables and nothing else:
--
--   bot_user_setting        a person's `/settings`, one row per platform + id
--   bot_scheduled_deletion  a secret message the Telegram bot will delete later
--
-- Update de-duplication and every rate limit reuse `service_quota`, whose keys
-- are digests of namespaced strings, so they need no table of their own.

CREATE TABLE "bot_user_setting" (
    "platform" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "delete_after_seconds" INTEGER NOT NULL DEFAULT 600,
    "language" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bot_user_setting_pkey" PRIMARY KEY ("platform","user_id")
);

CREATE TABLE "bot_scheduled_deletion" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "message_id" INTEGER NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bot_scheduled_deletion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bot_scheduled_deletion_due_at_idx" ON "bot_scheduled_deletion"("due_at");
