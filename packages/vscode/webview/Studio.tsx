import { remoteAccessOf, type StudioKind } from "../src/core/studios";
import type { Language } from "./strings";
import { BackgroundStudio } from "./studio/BackgroundStudio";
import { BlurhashStudio } from "./studio/BlurhashStudio";
import { CombineStudio } from "./studio/CombineStudio";
import { FaviconStudio } from "./studio/FaviconStudio";
import { FiltersStudio } from "./studio/FiltersStudio";
import { HostedStudio } from "./studio/HostedStudio";
import { KeyboardTester } from "./studio/KeyboardTester";
import { LinksStudio } from "./studio/LinksStudio";
import { MyIpStudio } from "./studio/MyIpStudio";
import { ModelLauncher } from "./studio/ModelLauncher";
import { MouseTester } from "./studio/MouseTester";
import { PaletteStudio } from "./studio/PaletteStudio";
import { PdfStudio } from "./studio/PdfStudio";
import { RedactStudio } from "./studio/RedactStudio";
import { RefreshTester } from "./studio/RefreshTester";
import { ScreenTester } from "./studio/ScreenTester";
import { SpeedStudio } from "./studio/SpeedStudio";
import { SplitStudio } from "./studio/SplitStudio";
import { WatermarkStudio } from "./studio/WatermarkStudio";
import { ImageStudio } from "./ImageStudio";

/** Which in-page tool a studio kind is. The kinds are the protocol's; a new one is a compile error here. */
export function Studio({
    kind,
    language,
    toolId,
    models,
}: {
    kind: StudioKind;
    language: Language;
    toolId: string;
    /** Whether this page may reach a remote host; if it may not, such a studio offers a tab that may. */
    models: boolean;
}) {
    const remote = remoteAccessOf(kind);

    if (remote !== null && !models) {
        return (
            <ModelLauncher
                language={language}
                toolId={toolId}
                note={remote === "speed" ? "speedTabNote" : "modelNote"}
            />
        );
    }

    switch (kind) {
        case "compress":
        case "convert":
        case "resize":
            return <ImageStudio kind={kind} language={language} />;
        case "filters":
            return <FiltersStudio language={language} />;
        case "palette":
            return <PaletteStudio language={language} />;
        case "split":
            return <SplitStudio language={language} />;
        case "combine":
            return <CombineStudio language={language} />;
        case "blurhash":
            return <BlurhashStudio language={language} />;
        case "favicon":
            return <FaviconStudio language={language} />;
        case "redact":
            return <RedactStudio language={language} />;
        case "protect":
            return <PdfStudio language={language} />;
        case "keyboard":
            return <KeyboardTester language={language} />;
        case "mouse":
            return <MouseTester language={language} />;
        case "screen":
            return <ScreenTester language={language} toolId={toolId} />;
        case "refresh":
            return <RefreshTester language={language} />;
        case "background":
            return <BackgroundStudio language={language} />;
        case "watermark":
            return <WatermarkStudio language={language} />;
        case "myip":
            return <MyIpStudio language={language} />;
        case "speed":
            return <SpeedStudio language={language} />;
        case "links":
            return <LinksStudio language={language} />;
        case "hosted":
            return <HostedStudio language={language} toolId={toolId} />;
    }
}
