const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createInterface } = require("node:readline");
const test = require("node:test");

test("preview one document over a private pipe", { timeout: 30000 }, async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "eaf-preview-"));
    const input = path.join(dir, "示例 & 1.md");
    const output = path.join(dir, "预览.html");
    const source = [
        "# Hello 世界", "", "**bold** and $x^2$", "",
        "```mermaid", "graph LR", "A-->B", "```", "",
        "```vega-lite",
        JSON.stringify({
            data: { values: [{ a: "A", b: 2 }] },
            mark: "bar",
            encoding: {
                x: { field: "a", type: "nominal" },
                y: { field: "b", type: "quantitative" },
            },
        }),
        "```", "",
        "```node {cmd, run_on_save}", 'console.log("example")', "```",
    ].join("\n");
    await fs.writeFile(input, source);

    const worker = spawn(process.execPath, [path.resolve(__dirname, "../render.js"), input, output], {
        env: { ...process.env, HOME: dir, USERPROFILE: dir },
        stdio: ["pipe", "pipe", "inherit"],
    });
    const exited = once(worker, "exit");
    t.after(async () => {
        if (worker.exitCode === null) worker.kill();
        await exited;
        await fs.rm(dir, { recursive: true, force: true });
    });
    const replies = createInterface({ input: worker.stdout })[Symbol.asyncIterator]();
    const next = async () => (await replies.next()).value;

    worker.stdin.write("light\n");
    assert.equal(await next(), "ok");
    const light = await fs.readFile(output, "utf8");
    assert.match(light, /Hello 世界/);
    assert.match(light, /mark-rect/);
    assert.match(light, /<strong>bold<\/strong>/);
    assert.match(light, /<span class="katex">/);
    assert.match(light, /<div class="mermaid">/);
    assert.match(light, /<div class="output-div"><\/div>/);
    assert.equal(await fs.readFile(input, "utf8"), source);

    worker.stdin.write("unexpected\nlight\ndark\n");
    assert.match(await next(), /^error: /);
    assert.equal(await next(), "ok");
    assert.equal(await next(), "ok");
    assert.notEqual(await fs.readFile(output, "utf8"), light);

    await fs.unlink(input);
    worker.stdin.write("light\n");
    assert.match(await next(), /^error: .*ENOENT/);
    await fs.writeFile(input, "# Updated");
    worker.stdin.write("light\n");
    assert.equal(await next(), "ok");
    assert.match(await fs.readFile(output, "utf8"), /Updated/);
    worker.stdin.end();
    assert.equal((await exited)[0], 0);
});
