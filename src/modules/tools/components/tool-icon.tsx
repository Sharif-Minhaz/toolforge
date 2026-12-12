import type { ToolIconName } from "../types";
import { TOOL_ICONS } from "./tool-icons";

type ToolIconProps = {
    name: ToolIconName;
    className?: string;
};

/** Resolves a catalog icon key to its Tabler component. */
export function ToolIcon({ name, className }: ToolIconProps) {
    const Icon = TOOL_ICONS[name];

    return <Icon className={className} stroke={1.75} aria-hidden="true" />;
}
