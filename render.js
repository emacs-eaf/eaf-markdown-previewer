const path = require("path");
const { readFile, writeFile } = require("node:fs/promises");
const os = require("os");
const http = require("http");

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
            enableScriptExecution: true,
        },
    });

    const inputString = await readFile(inputFile, "utf8");
    const { html, yamlConfig } = await engine.parseMD(inputString, {
        useRelativeFilePath: false,
        hideFrontMatter: true,
        isForPreview: false,
        runAllCodeChunks: true,
    });
    const output = await engine.generateHTMLTemplateForExport(html, yamlConfig, {
        isForPrint: false,
        isForPrince: false,
        offline: true,
        embedLocalImages: false,
    });

    await writeFile(outputFile, output);
}

async function server_handler(req, resp) {
    resp.writeHead(200, { "Content-Type": "text/plain" });
    try {
        const params = new URL(req.url, "http://127.0.0.1").searchParams;
        await render(params.get("input_file"), params.get("output_file"), params.get("dark_mode") === "true");
        resp.end("ok");
    } catch (err) {
        resp.end(err.message || String(err));
    }
}

http.createServer(server_handler).listen(Number(process.argv[2]), "127.0.0.1");
