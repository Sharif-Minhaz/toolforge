import { describe, expect, test } from "bun:test";

import { remotePageMayAsk, runsInRemoteTab } from "../src/core/studios";

describe("a remote tab, which runs a third party's script", () => {
    test("may ask for what its own tool and the shell need", () => {
        for (const type of [
            "ready",
            "opened",
            "openSite",
            "openInEditor",
            "favourite",
            "saveFile",
        ]) {
            expect(remotePageMayAsk(type), type).toBe(true);
        }
    });

    test("never reaches the sign-in, the stored keys, the clipboard or the network tools", () => {
        for (const type of [
            "run",
            "hosted",
            "links",
            "lookupIp",
            "copyText",
            "openUrl",
            "deliver",
            "useSelection",
            "protectPdf",
            "saveFiles",
            "openRemoteTab",
            "openCover",
        ]) {
            expect(remotePageMayAsk(type), type).toBe(false);
        }
    });

    test("keeps only the tools that need one", () => {
        expect(runsInRemoteTab("background")).toBe(true);
        expect(runsInRemoteTab("speed")).toBe(true);
        expect(runsInRemoteTab("hosted")).toBe(false);
        expect(runsInRemoteTab(null)).toBe(false);
    });
});
