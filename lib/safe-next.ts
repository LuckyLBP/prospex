/** Vart man får skickas efter inloggningen: bara till samtyckessidan, aldrig en adress någon annan valt. Ren. */
export function safeNext(value: unknown): string | null {
  return typeof value === "string" && /^\/oauth\/consent\?authorization_id=[A-Za-z0-9_-]{1,200}$/.test(value) ? value : null;
}
