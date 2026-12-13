import { useEffect, useState } from "preact/hooks";

import type { ToolView } from "../src/core/messages";
import { runsInRemoteTab } from "../src/core/studios";
import { send, subscribe } from "./bus";
import { Home } from "./Home";
import { text, type Language } from "./strings";
import { Job } from "./Job";
import { ScreenCover } from "./studio/ScreenCover";
import { ToolPanel } from "./ToolPanel";

type Loaded = {
    language: Language;
    tools: readonly ToolView[];
    categories: readonly { id: string; name: string }[];
    icons: Readonly<Record<string, string>>;
    favourites: readonly string[];
    recent: readonly string[];
};

export function App() {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [cover, setCover] = useState<string | null>(null);
    const [job, setJob] = useState(false);
    const [models, setModels] = useState(false);

    useEffect(() => {
        const unsubscribe = subscribe((message) => {
            switch (message.type) {
                case "init":
                    setLoaded({
                        language: message.language,
                        tools: message.tools,
                        categories: message.categories,
                        icons: message.icons,
                        favourites: message.favourites,
                        recent: message.recent,
                    });
                    // An openTool that beat the init here is kept, not overwritten with null.
                    setOpenId((current) => message.openToolId ?? current);
                    setCover(message.cover?.custom ?? null);
                    setJob(message.job);
                    setModels(message.models);
                    return;
                case "lists":
                    setLoaded((current) =>
                        current === null
                            ? current
                            : {
                                  ...current,
                                  favourites: message.favourites,
                                  recent: message.recent,
                              },
                    );
                    return;
                case "tools":
                    setLoaded((current) =>
                        current === null ? current : { ...current, tools: message.tools },
                    );
                    return;
                case "openTool":
                    setOpenId(message.toolId);
                    return;
                case "command":
                    // `clear` is the open tool's own business; only Home is ours.
                    if (message.name === "home") {
                        setOpenId(null);
                    }
                    return;
                default:
                    return;
            }
        });

        // Ask only once the listener exists: an effect runs after the first paint, and a
        // reply sent before it would be dropped, leaving the page on its placeholder.
        send({ type: "ready" });

        return unsubscribe;
    }, []);

    if (loaded === null) {
        return <p class="muted pad">…</p>;
    }

    if (job) {
        return <Job language={loaded.language} />;
    }

    if (cover !== null) {
        return (
            <ScreenCover
                language={loaded.language}
                custom={cover}
                onClose={() => send({ type: "closeCover" })}
            />
        );
    }

    const tool =
        openId === null ? undefined : loaded.tools.find((candidate) => candidate.id === openId);

    const open = (toolId: string): void => {
        const target = loaded.tools.find((candidate) => candidate.id === toolId);

        if (target === undefined) {
            return;
        }

        if (target.tier === "opensSite") {
            send({ type: "openSite", toolId });

            return;
        }

        // A remote tab is answered only for its own kind of tool (`remotePageMayAsk`), so any
        // other tool picked from its Home opens in an ordinary tab, where all of it works.
        if (models && !runsInRemoteTab(target.studio)) {
            send({ type: "openInEditor", toolId });

            return;
        }

        send({ type: "opened", toolId });
        setOpenId(toolId);
    };

    if (tool !== undefined) {
        return (
            <ToolPanel
                key={tool.id}
                tool={tool}
                language={loaded.language}
                models={models}
                favourite={loaded.favourites.includes(tool.id)}
                icon={loaded.icons[tool.icon]}
                onBack={() => setOpenId(null)}
            />
        );
    }

    return (
        <Home
            tools={loaded.tools}
            categories={loaded.categories}
            icons={loaded.icons}
            favourites={loaded.favourites}
            recent={loaded.recent}
            language={loaded.language}
            onOpen={open}
            label={(key) => text(loaded.language, key)}
        />
    );
}
