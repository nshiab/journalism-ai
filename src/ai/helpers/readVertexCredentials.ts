import { readFile } from "node:fs/promises";

export default async function readVertexCredentials(
  credentials: { email: string; privateKey: string } | string,
): Promise<{ client_email: string; private_key: string }> {
  let email: unknown;
  let privateKey: unknown;

  if (typeof credentials === "string") {
    let file: unknown;
    try {
      file = JSON.parse(await readFile(credentials, "utf-8"));
    } catch {
      throw new Error("Unable to read the Vertex AI service-account JSON file.");
    }
    if (typeof file === "object" && file !== null) {
      email = "client_email" in file ? file.client_email : undefined;
      privateKey = "private_key" in file ? file.private_key : undefined;
    }
  } else {
    email = credentials?.email;
    privateKey = credentials?.privateKey;
  }

  if (
    typeof email !== "string" ||
    email.trim() === "" ||
    typeof privateKey !== "string" ||
    privateKey.trim() === ""
  ) {
    throw new Error("Vertex AI credentials must include a service-account email and private key.");
  }

  return { client_email: email, private_key: privateKey };
}
