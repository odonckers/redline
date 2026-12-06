// Builds the Redline website: content/*.md and content/*.html go through one
// template into out/. Run with Node 24: `node build.mjs`.
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { Marked } from "marked";

const root = import.meta.dirname;
const contentDir = join(root, "content");
const outDir = join(root, "out");
const repo = "https://github.com/odonckers/redline";

// A page file starts with a front matter block of `key: value` lines.
function parsePage(file, source) {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
	if (!match) throw new Error(`${file}: missing front matter`);
	const meta = Object.fromEntries(
		match[1].split("\n").map((line) => {
			const at = line.indexOf(":");
			return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
		}),
	);
	for (const key of ["title", "description"]) {
		if (!meta[key]) throw new Error(`${file}: front matter needs ${key}`);
	}
	const stem = file.slice(0, -extname(file).length);
	return {
		file,
		slug: stem === "index" ? "" : stem,
		kind: extname(file) === ".md" ? "doc" : "home",
		title: meta.title,
		nav: meta.nav ?? meta.title,
		order: Number(meta.order ?? 0),
		description: meta.description,
		body: source.slice(match[0].length),
	};
}

const escapeHtml = (text) =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const unescapeHtml = (text) =>
	text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");

// Small highlighters for the two languages the docs use. Each takes one line
// of raw text and returns HTML.
const span = (cls, text) => `<span class="tok-${cls}">${escapeHtml(text)}</span>`;

function highlightToml(line) {
	const comment = /^(.*?)(\s*#[^"]*)$/.exec(line);
	if (comment && !/^\s*#/.test(line)) return highlightToml(comment[1]) + span("comment", comment[2]);
	if (/^\s*#/.test(line)) return span("comment", line);
	if (/^\s*\[/.test(line)) return span("section", line);
	const pair = /^(\s*)("[^"]*"|[\w-]+)(\s*=\s*)(.*)$/.exec(line);
	if (pair) return escapeHtml(pair[1]) + span("key", pair[2]) + escapeHtml(pair[3]) + highlightValue(pair[4]);
	return escapeHtml(line);
}

function highlightValue(value) {
	return value
		.split(/("(?:[^"\\]|\\.)*")/)
		.map((part) => {
			if (!part.startsWith('"')) return escapeHtml(part);
			return part
				.split(/(\$\{\w+\})/)
				.map((piece) => (piece.startsWith("${") ? span("var", piece) : span("string", piece)))
				.join("");
		})
		.join("");
}

function highlightShell(line) {
	if (/^\s*#/.test(line)) return span("comment", line);
	const prompt = /^(\$ )(.*)$/.exec(line);
	if (prompt) return span("prompt", prompt[1]) + highlightCommand(prompt[2]);
	return escapeHtml(line);
}

function highlightCommand(command) {
	return command
		.split(/('[^']*'|"[^"]*")/)
		.map((part) => (/^['"]/.test(part) ? span("string", part) : escapeHtml(part)))
		.join("");
}

const highlighters = { toml: highlightToml, sh: highlightShell };

// Rewrites every <code class="language-x"> block in finished HTML, so pages
// written in HTML and pages written in Markdown get the same treatment.
function highlightBlocks(html) {
	return html.replace(/<pre><code class="language-(\w+)">([\s\S]*?)<\/code><\/pre>/g, (whole, lang, code) => {
		const highlight = highlighters[lang];
		const lines = unescapeHtml(code).replace(/\n$/, "").split("\n");
		const body = highlight ? lines.map(highlight).join("\n") : escapeHtml(lines.join("\n"));
		const label = { toml: "config.toml" }[lang];
		const caption = label ? `<span class="code-label">${label}</span>` : "";
		return `<div class="code" data-lang="${lang}">${caption}<pre tabindex="0"><code class="language-${lang}">${body}</code></pre></div>`;
	});
}

// Sets apostrophes inside words as typographic ones, outside code.
const curlyApostrophes = (html) =>
	html
		.split(/(<code[\s\S]*?<\/code>)/)
		.map((part) => (part.startsWith("<code") ? part : part.replace(/(\w)(?:&#39;|')(\w)/g, "$1\u2019$2")))
		.join("");

const slugify = (text) =>
	text
		.toLowerCase()
		.replace(/<[^>]+>/g, "")
		.replace(/&[a-z]+;/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

function markdown() {
	const marked = new Marked({ gfm: true });
	marked.use({
		renderer: {
			heading({ tokens, depth }) {
				const text = this.parser.parseInline(tokens);
				if (depth === 1) return `<h1>${text}</h1>\n`;
				const id = slugify(text);
				return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${depth}>\n`;
			},
			table(token) {
				const head = token.header.map((cell) => `<th scope="col">${this.parser.parseInline(cell.tokens)}</th>`).join("");
				const rows = token.rows
					.map((row) => `<tr>${row.map((cell) => `<td>${this.parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`)
					.join("\n");
				return `<div class="table-wrap" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>\n`;
			},
			link({ href, title, tokens }) {
				const text = this.parser.parseInline(tokens);
				const external = /^https?:/.test(href);
				const attrs = external ? ' rel="noopener"' : "";
				return `<a href="${href}"${title ? ` title="${title}"` : ""}${attrs}>${text}</a>`;
			},
		},
	});
	return marked;
}

function wordmark() {
	return `<a class="wordmark" href="{{root}}" aria-label="Redline home"><span class="wordmark-bar" aria-hidden="true"></span>redline</a>`;
}

function navigation(pages, current) {
	const links = pages
		.filter((page) => page.kind === "doc")
		.map((page) => {
			const here = page === current ? ' aria-current="page"' : "";
			return `<li><a href="{{root}}${page.slug}/"${here}>${page.nav}</a></li>`;
		})
		.join("");
	return `<header class="site-header">
	<div class="container header-row">
		${wordmark()}
		<nav class="site-nav" aria-label="Site">
			<ul class="nav-links">${links}</ul>
		</nav>
		<a class="nav-repo" href="${repo}" rel="noopener">GitHub</a>
		<details class="nav-menu">
			<summary>Menu</summary>
			<ul>${links}<li><a href="${repo}" rel="noopener">GitHub</a></li></ul>
		</details>
	</div>
</header>`;
}

function footer(pages) {
	const docs = pages
		.filter((page) => page.kind === "doc")
		.map((page) => `<li><a href="{{root}}${page.slug}/">${page.title}</a></li>`)
		.join("");
	return `<footer class="site-footer">
	<div class="container footer-grid">
		<div class="footer-mast">
			${wordmark()}
			<p>A terminal client for issue trackers. Redmine first.</p>
		</div>
		<nav aria-label="Documentation"><ul>${docs}</ul></nav>
		<ul class="footer-meta">
			<li><a href="${repo}" rel="noopener">Source on GitHub</a></li>
			<li><a href="${repo}/issues" rel="noopener">Issues</a></li>
			<li><a href="${repo}/blob/main/LICENSE" rel="noopener">Apache License 2.0</a></li>
			<li><a href="{{root}}assets/fonts/OFL.txt">Martian Mono, SIL OFL 1.1</a></li>
		</ul>
	</div>
</footer>`;
}

function docLayout(pages, page, html) {
	const docs = pages.filter((p) => p.kind === "doc");
	const index = docs.indexOf(page);
	const prev = docs[index - 1];
	const next = docs[index + 1];
	const sidebar = docs
		.map((p) => `<li><a href="{{root}}${p.slug}/"${p === page ? ' aria-current="page"' : ""}>${p.title}</a></li>`)
		.join("");
	const pager = [
		prev ? `<a class="pager-prev" href="{{root}}${prev.slug}/"><span>Previous</span>${prev.title}</a>` : "<span></span>",
		next ? `<a class="pager-next" href="{{root}}${next.slug}/"><span>Next</span>${next.title}</a>` : "<span></span>",
	].join("");
	return `<div class="container doc-grid">
	<nav class="doc-side" aria-label="Documentation"><p class="doc-side-head">Docs</p><ol>${sidebar}</ol></nav>
	<article class="doc page-${page.slug}">
		${html}
		<nav class="pager" aria-label="Previous and next page">${pager}</nav>
		<p class="doc-edit"><a href="${repo}/edit/main/site/content/${page.file}" rel="noopener">Edit this page on GitHub</a></p>
	</article>
</div>`;
}

function shell(pages, page, main) {
	const title = page.kind === "home" ? `Redline: ${page.title}` : `${page.title} · Redline`;
	const root = page.slug ? "../" : "./";
	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<meta name="color-scheme" content="dark light">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(page.description)}">
<link rel="icon" href="{{root}}assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="{{root}}assets/fonts/martian-mono-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{{root}}assets/site.css">
</head>
<body class="${page.kind === "home" ? "home" : "docs"}">
<a class="skip-link" href="#main">Skip to content</a>
${navigation(pages, page)}
<main id="main">
${main}
</main>
${footer(pages)}
<script src="{{root}}assets/site.js" defer></script>
</body>
</html>
`;
	return highlightBlocks(html).replaceAll("{{root}}", root);
}

async function build() {
	const files = (await readdir(contentDir)).filter((file) => /\.(md|html)$/.test(file));
	const pages = await Promise.all(
		files.map(async (file) => parsePage(file, await readFile(join(contentDir, file), "utf8"))),
	);
	pages.sort((a, b) => a.order - b.order);
	const md = markdown();

	await rm(outDir, { recursive: true, force: true });
	await mkdir(outDir, { recursive: true });
	await cp(join(root, "assets"), join(outDir, "assets"), { recursive: true });
	// The app's screenshots and demo live once, in the repo's assets/, where the VHS tapes write them.
	await cp(join(root, "..", "assets", "screenshots"), join(outDir, "assets", "shots"), { recursive: true });
	await cp(join(root, "..", "assets", "demo.gif"), join(outDir, "assets", "shots", "demo.gif"));

	for (const page of pages) {
		const main = page.kind === "doc" ? docLayout(pages, page, curlyApostrophes(md.parse(page.body))) : page.body;
		const dir = join(outDir, page.slug);
		await mkdir(dir, { recursive: true });
		await writeFile(join(dir, "index.html"), shell(pages, page, main));
		console.log(`wrote ${join("out", page.slug, "index.html")}`);
	}
	await writeFile(join(outDir, ".nojekyll"), "");
}

await build();
