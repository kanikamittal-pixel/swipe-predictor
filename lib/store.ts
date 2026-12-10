import { promises as fs } from "fs";
import path from "path";

// Local JSON storage. Fine for running on a laptop; swap for a database before deploying,
// because serverless file systems are read-only / ephemeral.
const DATA = path.join(process.cwd(), "data");
const RUNTIME = path.join(DATA, "runtime");

export async function readData<T>(rel: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path.join(DATA, rel), "utf8")) as T;
  } catch {
    return fallback;
  }
}

export async function readRuntime<T>(name: string, fallback: T): Promise<T> {
  return readData(path.join("runtime", name), fallback);
}

export async function writeRuntime(name: string, value: unknown): Promise<void> {
  await fs.mkdir(RUNTIME, { recursive: true });
  const file = path.join(RUNTIME, name);
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2));
  await fs.rename(tmp, file);
}

export async function listCorpusFiles(): Promise<string[]> {
  try {
    const dir = path.join(DATA, "corpus");
    return (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).map((f) => path.join("corpus", f));
  } catch {
    return [];
  }
}
