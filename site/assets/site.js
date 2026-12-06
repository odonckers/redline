// Two small touches. The site works without them.

// Copy buttons on shell blocks. Copies the commands without the "$ " prompt.
for (const block of document.querySelectorAll('.code[data-lang="sh"]')) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "copy";
	button.textContent = "copy";
	button.addEventListener("click", async () => {
		const text = block.querySelector("code").textContent.replace(/^\$ /gm, "");
		try {
			await navigator.clipboard.writeText(text);
			button.textContent = "copied";
			button.dataset.done = "";
		} catch {
			button.textContent = "select and copy";
		}
		setTimeout(() => {
			button.textContent = "copy";
			delete button.dataset.done;
		}, 1400);
	});
	block.append(button);
}

// The TUI on the landing page answers j, k, the arrows, g and G while it has focus.
const tui = document.querySelector("[data-tui]");
if (tui) {
	const rows = [...tui.querySelectorAll(".tui-list tbody tr")];
	const field = (name) => tui.querySelector(`[data-field="${name}"]`);
	let at = rows.findIndex((row) => row.classList.contains("is-selected"));

	const select = (index) => {
		at = Math.max(0, Math.min(rows.length - 1, index));
		rows.forEach((row, i) => row.classList.toggle("is-selected", i === at));
		const cells = rows[at].cells;
		field("id").textContent = cells[0].textContent;
		field("kind").textContent = cells[1].textContent;
		field("title").textContent = cells[3].textContent;
		field("status").textContent = rows[at].dataset.status;
		field("milestone").textContent = rows[at].dataset.milestone;
		field("pos").textContent = String(at + 1);
	};

	let pending = "";
	tui.addEventListener("keydown", (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const moves = {
			j: () => select(at + 1),
			ArrowDown: () => select(at + 1),
			k: () => select(at - 1),
			ArrowUp: () => select(at - 1),
			G: () => select(rows.length - 1),
			End: () => select(rows.length - 1),
			Home: () => select(0),
		};
		if (event.key === "g") {
			if (pending === "g") select(0);
			pending = pending === "g" ? "" : "g";
			event.preventDefault();
			return;
		}
		pending = "";
		const move = moves[event.key];
		if (!move) return;
		event.preventDefault();
		move();
	});
	tui.addEventListener("click", (event) => {
		const row = event.target.closest(".tui-list tbody tr");
		if (row) select(rows.indexOf(row));
	});
}
