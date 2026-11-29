// Tests the actual static service. This is not a microphone or speech-quality test.
const base = new URL(process.argv[2] ?? "http://localhost:8080");
if (!["http:", "https:"].includes(base.protocol)) throw new Error("Expected an HTTP(S) service URL");

async function check(path, marker) {
  const url = new URL(path, base);
  let lastError;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      if (!response.headers.get("content-type")?.includes("text/html")) throw new Error("Expected HTML");
      if (!(await response.text()).includes(marker)) throw new Error("Wrong page content");
      console.log(`GET ${path} → 200 (expected page)`);
      return;
    } catch (error) { lastError = error; }
    if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`${url}: ${String(lastError)}`);
}

try {
  await check("/", 'id="root"');
  await check("/speech-test.html", 'id="speech-test"');
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
