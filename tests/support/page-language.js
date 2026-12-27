import { afterEach } from "@jest/globals";

// Every test starts on an English page. The library formats numbers in the
// language of the page and falls back to the one of the machine without it.
document.documentElement.lang = "en-US";

afterEach(() => {
    document.documentElement.lang = "en-US";
});
