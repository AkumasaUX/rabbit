const encoder = new TextEncoder();
const ITERATIONS = 100000;

function hex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function unhex(value) {
  return Uint8Array.from(
    value.match(/.{2}/g).map(b => parseInt(b, 16))
  );
}

export function randomToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(password),
    "PBKDF2", false, ["deriveBits"]
  );

  const result = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: ITERATIONS,
    hash: "SHA-256"
  }, key, 256);

  return `pbkdf2$${ITERATIONS}$${hex(salt)}$${hex(result)}`;
}

export async function verifyPassword(password, stored) {
  const [algorithm, iterations, salt, expected] = stored.split("$");

  if (
    algorithm !== "pbkdf2" ||
    Number(iterations) !== ITERATIONS ||
    !/^[a-f0-9]{32}$/.test(salt) ||
    !/^[a-f0-9]{64}$/.test(expected)
  ) return false;

  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(password),
    "PBKDF2", false, ["deriveBits"]
  );

  const result = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt: unhex(salt),
    iterations: ITERATIONS,
    hash: "SHA-256"
  }, key, 256);

  const actual = new Uint8Array(result);
  const target = unhex(expected);

  let difference = 0;

  for (let i = 0; i < actual.length; i++) {
    difference |= actual[i] ^ target[i];
  }

  return difference === 0;
}

export async function hashToken(token, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  return hex(await crypto.subtle.sign(
    "HMAC", key, encoder.encode(token)
  ));
}
