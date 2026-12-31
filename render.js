const path = require("path");
const { readFile, rename, writeFile } = require("node:fs/promises");
const os = require("os");
const { createInterface } = require("node:readline");

const mume = require("@shd101wyy/mume");

async function render(inputFile, outputFile, darkMode) {
    const configPath = path.resolve(os.homedir(), ".mume");
    await mume.init(configPath);

    const engine = new mume.MarkdownEngine({
        filePath: inputFile,
        config: {
            configPath: configPath,
            previewTheme: darkMode ? "atom-dark.css" : "atom-light.css",
            mermaidTheme: darkMode ? "mermaid.dark.css" : "mermaid.css",
            codeBlockTheme: darkMode ? "atom-dark.css" : "atom-light.css",
            printBackground: true,
            enableScriptExecution: false,
        },
    });

    const inputString = await readFile(inputFile, "utf8");
    const { html, yamlConfig } = await engine.parseMD(inputString, {
        useRelativeFilePath: false,
        hideFrontMatter: true,
        isForPreview: false,
        runAllCodeChunks: false,
        triggeredBySave: false,
    });
    const output = await engine.generateHTMLTemplateForExport(html, yamlConfig, {
        isForPrint: false,
        isForPrince: false,
        offline: true,
        embedLocalImages: false,
    });

    // The buffer owns a private directory. Publish only complete previews.
    const staging = outputFile + ".tmp";
    await writeFile(staging, output, { mode: 0o600 });
    await rename(staging, outputFile);
}

async function main() {
    const [, , inputFile, outputFile] = process.argv;
    if (!inputFile || !outputFile) {
        throw new Error("Expected input and output paths from EAF");
    }

    const requests = createInterface({ input: process.stdin, crlfDelay: Infinity });
    for await (const theme of requests) {
        try {
            if (theme !== "dark" && theme !== "light") {
                throw new Error("Expected a preview theme");
            }
            await render(inputFile, outputFile, theme === "dark");
            process.stdout.write("ok\n");
        } catch (err) {
            const message = String(err.message || err).replace(/[\r\n]+/g, " ");
            process.stdout.write(`error: ${message}\n`);
        }
    }
    // Mume watches its config directory, so exit when EAF closes the pipe.
    process.exit(0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
