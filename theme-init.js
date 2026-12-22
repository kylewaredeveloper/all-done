(() => {
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch { /* private mode */ }
    const dark = saved === "dark" || (saved !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#131519" : "#f4f5f7";
  })();
