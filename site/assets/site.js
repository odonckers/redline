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
