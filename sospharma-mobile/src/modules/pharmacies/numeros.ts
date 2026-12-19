import type { NumeroFiche, Pharmacie } from '@/commun/api';

/** Les 10 derniers chiffres : « +225 07 07 00 00 02 » et « 0707000002 » sont le même numéro. */
function cle(numero: string): string {
  return numero.replace(/\D/g, '').slice(-10);
}

/**
 * Les numéros de la fiche autres que celui du bouton « Appeler » (`telephone`), sans doublon,
 * dans l'ordre de l'API. Vide pour une fiche en cache d'une version qui ne les recevait pas.
 */
export function autresNumeros(p: Pick<Pharmacie, 'telephone' | 'telephones'>): NumeroFiche[] {
  const vus = new Set(p.telephone ? [cle(p.telephone)] : []);
  return (p.telephones ?? []).filter((n) => {
    const c = cle(n.numero);
    if (!c || vus.has(c)) return false;
    vus.add(c);
    return true;
  });
}
