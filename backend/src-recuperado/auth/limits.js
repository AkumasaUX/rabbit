export async function allowAttempt(env, identifier, limit = 5) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;

  const row = await env.DB.prepare(`
    INSERT INTO auth_attempts
      (identifier, attempts, blocked_until, updated_at)
    VALUES (?, 1, 0, ?)
    ON CONFLICT(identifier) DO UPDATE SET
      attempts = CASE
        WHEN updated_at <= ? THEN 1
        ELSE attempts + 1
      END,
      updated_at = CASE
        WHEN updated_at <= ? THEN excluded.updated_at
        ELSE updated_at
      END
    RETURNING attempts
  `).bind(identifier, now, now-windowMs, now-windowMs).first();

  return row.attempts <= limit;
}
