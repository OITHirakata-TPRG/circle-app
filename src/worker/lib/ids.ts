/** 内部IDは、UUID(docs/03-data.md の2.1)。 */
export function newId(): string {
  return crypto.randomUUID()
}
