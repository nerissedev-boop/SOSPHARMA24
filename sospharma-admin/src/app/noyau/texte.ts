/** Comparer deux noms sans accents, casse, espaces ni tirets : « san pedro » retrouve San-Pédro. */
export function cleNom(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}
