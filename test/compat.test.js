import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { fromHtml } from "hast-util-from-html";
import { renderMarkdown } from "../preview.js";

const dir = path.resolve("中文 & figures #1");
const input = path.join(dir, "docs.md");
const preview = source => renderMarkdown(source, input, "light");

test("render GFM, footnotes, tasks and formulas without an export engine", async () => {
    const html = await preview([
        "---", "title: metadata only", "---", "## Hello", "",
        "| x | y |", "| --- | --- |", "| a | b |", "",
        "- [x] done", "- [ ] pending", "",
        "H~2~O and 2^3^, ~~old~~, ==new== and $x^2$.[^ref]", "",
        "[^ref]: note", "",
        "~~~js", "const n = 2;", "~~~",
    ].join("\n"));
    assert.doesNotMatch(html, /metadata only/);
    for (const value of ["<table>", "<td>a</td>", "disabled checked", "disabled>",
        "<sub>2</sub>", "<sup>3</sup>", "<mark>new</mark>", "katex-mathml",
        "footnote-ref", "hljs-keyword", 'id="hello"']) {
        assert.ok(html.includes(value), value);
    }
});

test("resolve Markdown and HTML resources against the source, retaining anchors", async () => {
    const html = await preview([
        "[Section](#intro) [Next](./next.md) ![Logo](<my logo.png>)",
        "", '<details open><summary>Text</summary><img src="photo.png"></details>',
    ].join("\n"));
    const links = [];
    function collect(node) {
        if (node.tagName === "a") links.push(node.properties.href);
        if (node.tagName === "img") links.push(node.properties.src);
        node.children?.forEach(collect);
    }
    collect(fromHtml(html));
    assert.ok(links.includes("#intro"));
    for (const file of ["next.md", "my logo.png", "photo.png"]) {
        const url = pathToFileURL(path.join(dir, file)).href;
        assert.ok(links.includes(url), file);
    }
    assert.match(html, /<summary>Text<\/summary>/);
});

test("filter active HTML and display command chunks as code", async () => {
    const html = await preview([
        '<script>unwanted()</script>', "", '<a href="javascript:unwanted()">link</a>',
        "", '<img src="test.png" onerror="unwanted()">', "",
        "~~~python {cmd, run_on_save}", "print(42)", "~~~",
    ].join("\n"));
    assert.doesNotMatch(html, /unwanted|<script|onerror=/i);
    assert.match(html, /language-python/);
    assert.match(html, /42/);
});

test("support local MathJax rendering and isolate formula settings", async () => {
    const math = await preview("---\nmathRenderingOption: MathJax\n---\n\n$x^2$");
    assert.match(math, /<mjx-container/);
    assert.match(await preview("$x^2$"), /class="katex"/);
});

test("show invalid chart source without losing the rest of the preview", async () => {
    const html = await preview("~~~vega-lite\nx: [\n~~~\n\nAfter the diagram");
    assert.match(html, /role="alert"/);
    assert.match(html, /After the diagram/);
});

test("the bundled sample includes two Mermaid diagrams and the class diagram", async () => {
    const demo = new URL("../demo.md", import.meta.url);
    const html = await preview(await readFile(demo, "utf8"));
    assert.equal(html.match(/class="mermaid"/g)?.length, 2);
    assert.match(html, /class="katex"/);
    assert.match(html, /footnote-ref/);
    if (process.env.EAF_TEST_JAVA) assert.match(html, /data:image\/png;base64,iVBOR/);
    else assert.match(html, /data:image\/png;base64,iVBOR|PlantUML|spawn java/);
});

test("horizontal rules around prose do not turn the first paragraph into metadata", async () => {
    const html = await preview("---\n\nKeep this paragraph.\n\n---\n");
    assert.match(html, /Keep this paragraph/);
    assert.equal(html.match(/<hr>/g)?.length, 2);
});
