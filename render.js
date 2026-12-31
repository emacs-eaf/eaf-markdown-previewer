import { readFile, rename, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { renderMarkdown } from "./preview.js";

const [, , inputFile, outputFile] = process.argv;
if (!inputFile || !outputFile) throw new Error("Expected input and output paths from EAF");

// A buffer owns one input and one private output. Only its theme can change.
const requests = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const theme of requests) {
    try {
        if (theme !== "dark" && theme !== "light") throw new Error("Expected a preview theme");
        const source = await readFile(inputFile, "utf8");
        const html = await renderMarkdown(source, inputFile, theme);
        const staging = outputFile + ".tmp";
        await writeFile(staging, html, { mode: 0o600 });
        await rename(staging, outputFile);
        process.stdout.write("ok\n");
    } catch (err) {
        const message = String(err.message || err).replace(/[\r\n]+/g, " ");
        process.stdout.write("error: " + message + "\n");
    }
}
