import { render } from "preact";

import { parseHostMessage } from "../src/core/messages";
import { App } from "./App";
import { dispatch } from "./bus";
import "./styles.css";

window.addEventListener("message", (event: MessageEvent<unknown>) => {
    const message = parseHostMessage(event.data);

    if (message !== null) {
        dispatch(message);
    }
});

const root = document.getElementById("app");

if (root !== null) {
    render(<App />, root);
}
