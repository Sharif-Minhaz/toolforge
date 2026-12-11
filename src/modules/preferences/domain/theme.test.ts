import { describe, expect, test } from "bun:test";

import { THEME_BOOT_SCRIPT, THEME_STORAGE_KEY } from "./theme";

type FakeRoot = { classes: Set<string>; colorScheme: string };

/** Runs the boot script against a stored choice and an OS preference. */
function boot(stored: string | null, prefersDark: boolean): FakeRoot {
    const root: FakeRoot = { classes: new Set(), colorScheme: "" };
    const documentElement = {
        classList: {
            toggle: (name: string, on: boolean) => {
                if (on) {
                    root.classes.add(name);
                } else {
                    root.classes.delete(name);
                }
            },
        },
        style: {
            set colorScheme(value: string) {
                root.colorScheme = value;
            },
        },
    };
    const localStorage = {
        getItem: (key: string) => (key === THEME_STORAGE_KEY ? stored : null),
    };
    const matchMedia = () => ({ matches: prefersDark });

    new Function("localStorage", "matchMedia", "document", THEME_BOOT_SCRIPT)(
        localStorage,
        matchMedia,
        { documentElement },
    );

    return root;
}

describe("THEME_BOOT_SCRIPT", () => {
    test("an explicit choice wins over the operating system", () => {
        expect(boot("dark", false).classes.has("dark")).toBe(true);
        expect(boot("light", true).classes.has("dark")).toBe(false);
    });

    test("system, or no choice yet, follows the operating system", () => {
        expect(boot("system", true).classes.has("dark")).toBe(true);
        expect(boot(null, true).classes.has("dark")).toBe(true);
        expect(boot(null, false).classes.has("dark")).toBe(false);
    });

    test("sets the colour scheme to match, so native controls agree", () => {
        expect(boot("dark", false).colorScheme).toBe("dark");
        expect(boot("light", true).colorScheme).toBe("light");
    });

    test("never throws when storage is unavailable", () => {
        expect(() =>
            new Function("localStorage", "matchMedia", "document", THEME_BOOT_SCRIPT)(
                null,
                null,
                null,
            ),
        ).not.toThrow();
    });
});
