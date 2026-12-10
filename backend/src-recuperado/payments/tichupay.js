const BASE_URL = "https://tichupay.com";

export class TichuPayError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "TichuPayError";
    this.status = options.status ?? null;
    this.code = options.code ?? null;
  }
}

function safeCode(value) {
  return typeof value === "string" &&
    /^[A-Z0-9_-]{1,80}$/.test(value)
    ? value
    : null;
}

async function apiRequest(env, path, method, body) {
  if (!env.TICHUPAY_API_KEY) {
    throw new TichuPayError(
      "TichuPay credentials missing",
      { code: "CREDENTIALS_MISSING" }
    );
  }

  const response = await fetch(BASE_URL + path, {
    method,
    headers: {
      "x-api-key": env.TICHUPAY_API_KEY,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: undefined
  });

  if (response.status >= 300 && response.status < 400) {
  const location = response.headers.get("Location");
  const target = location ? new URL(location, BASE_URL + path) : null;
  console.error("PIX_REDIRECT", JSON.stringify({
    status: response.status,
    origin: target?.origin,
    pathname: target?.pathname
  }));
  throw new Error("TichuPay redirect blocked");
}
let payload = null;

  try {
    payload = await response.json();
  } catch {
    if (response.ok) {
      throw new TichuPayError(
        "Invalid TichuPay JSON",
        { status: response.status, code: "INVALID_JSON" }
      );
    }
  }

  if (!response.ok) {
    throw new TichuPayError(
      "TichuPay HTTP " + response.status,
      {
        status: response.status,
        code: safeCode(payload?.code)
      }
    );
  }

  return payload;
}

function amountInCents(value) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return null;
  }

  const cents = Math.round(amount * 100);

  return Number.isSafeInteger(cents) ? cents : null;
}

export function validatePixTransaction(
  tx,
  payment,
  options = {}
) {
  const allowedStatuses = options.allowedStatuses ?? [
    "pending",
    "paid",
    "expired",
    "cancelled"
  ];

  if (!tx || typeof tx !== "object" ||
      typeof tx.id !== "string" || !tx.id ||
      tx.external_id !== payment.external_id ||
      amountInCents(tx.amount) !== payment.amount_cents ||
      !allowedStatuses.includes(tx.status)) {
    throw new TichuPayError(
      "Invalid TichuPay transaction",
      { code: "TRANSACTION_MISMATCH" }
    );
  }

  if (options.requirePix &&
      (!tx.pix_copia_cola || !tx.qr_code_base64)) {
    throw new TichuPayError(
      "Incomplete TichuPay transaction",
      { code: "PIX_DATA_MISSING" }
    );
  }

  return tx;
}

export function describeTichuPayError(error) {
  const msg = String(error?.message || "");
  console.error("PIX_ERROR_DETAIL", JSON.stringify({
    headerError: /header|ByteString|character/i.test(msg),
    redirectError: /redirect/i.test(msg),
    networkError: /fetch|network|connect|DNS|TLS/i.test(msg),
    timeoutError: /timeout|abort/i.test(msg),
    unsupportedError: /not a function|not supported/i.test(msg)
  }));
  return {
    name: error instanceof Error
      ? error.name
      : "UnknownError",
    status: Number.isInteger(error?.status)
      ? error.status
      : null,
    code: safeCode(error?.code)
  };
}

export async function createPix(env, payment) {
  if (env.TICHUPAY_AMOUNT_UNIT !== "BRL") {
    throw new Error("Payment amount unit not confirmed");
  }

  if (!Number.isSafeInteger(payment.amount_cents) ||
      payment.amount_cents <= 0) {
    throw new Error("Invalid payment amount");
  }

  const result = await apiRequest(
    env,
    "/api/pix/create",
    "POST",
    {
      amount: payment.amount_cents / 100,
      description: payment.description,
      external_id: payment.external_id,
      webhook_url: payment.webhook_url,
      expiration: 1800
    }
  );

  const tx = result?.transaction;

  console.log("PIX_RESPONSE_DIAG", JSON.stringify({
    rootKeys: Object.keys(result || {}),
    transactionKeys: Object.keys(tx || {}),
    success: result?.success === true,
    hasId: Boolean(tx?.id),
    externalIdMatch:
      tx?.external_id === payment.external_id,
    amountMatch:
      amountInCents(tx?.amount) === payment.amount_cents,
    status: tx?.status,
    hasPix: Boolean(tx?.pix_copia_cola),
    hasQR: Boolean(tx?.qr_code_base64)
  }));

  if (result?.success !== true) {
    throw new TichuPayError(
      "Invalid TichuPay response",
      { code: "CREATE_NOT_CONFIRMED" }
    );
  }

  return validatePixTransaction(tx, payment, {
    allowedStatuses: ["pending"],
    requirePix: true
  });
}

export async function consultPix(env, id) {
  if (!id || typeof id !== "string") {
    throw new Error("Invalid transaction ID");
  }

  return await apiRequest(
    env,
    "/api/pix/" + encodeURIComponent(id),
    "GET"
  );
}




