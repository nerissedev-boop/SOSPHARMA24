import { DatePipe, DecimalPipe, formatNumber } from '@angular/common';
import { Component, LOCALE_ID, computed, inject, input } from '@angular/core';

const LARGEUR = 600;
const HAUTEUR = 160;

/**
 * Points d'une ligne brisée dans un cadre largeur × hauteur, 0 en bas et le maximum en haut.
 * Un trait de marge en haut et en bas : le tracé ne se colle pas aux filets.
 */
export function tracer(valeurs: number[], largeur = LARGEUR, hauteur = HAUTEUR): string {
  const max = Math.max(...valeurs, 1);
  const pas = valeurs.length > 1 ? largeur / (valeurs.length - 1) : 0;
  return valeurs
    .map((v, i) => `${round(i * pas)},${round(hauteur - 2 - (v / max) * (hauteur - 4))}`)
    .join(' ');
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Actifs par période, en ligne brisée. Le tableau qui suit reste la source des chiffres. */
@Component({
  selector: 'app-courbe-actifs',
  imports: [DatePipe, DecimalPipe],
  template: `
    <div class="flex gap-2">
      <div
        class="flex flex-col justify-between text-right text-xs text-texte-2 tabular-nums"
        aria-hidden="true"
      >
        <span>{{ max() | number }}</span>
        <span>0</span>
      </div>
      <div class="min-w-0 flex-1">
        <svg
          class="block h-40 w-full"
          [attr.viewBox]="'0 0 ' + largeur + ' ' + hauteur"
          preserveAspectRatio="none"
          role="img"
          aria-labelledby="courbe-titre courbe-desc"
        >
          <title id="courbe-titre">{{ titre() }}</title>
          <desc id="courbe-desc">{{ description() }}</desc>
          <line
            x1="0"
            y1="1"
            [attr.x2]="largeur"
            y2="1"
            class="stroke-filet"
            vector-effect="non-scaling-stroke"
          />
          <line
            x1="0"
            [attr.y1]="hauteur - 1"
            [attr.x2]="largeur"
            [attr.y2]="hauteur - 1"
            class="stroke-filet"
            vector-effect="non-scaling-stroke"
          />
          <polyline
            [attr.points]="points()"
            class="fill-none stroke-marque"
            stroke-width="2"
            stroke-linejoin="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <div class="mt-1 flex justify-between text-xs text-texte-2 tabular-nums" aria-hidden="true">
          <span>{{ debuts()[0] | date: 'd MMM y' }}</span>
          <span>{{ debuts().at(-1) | date: 'd MMM y' }}</span>
        </div>
      </div>
    </div>
  `,
})
export class CourbeActifs {
  private readonly locale = inject(LOCALE_ID);

  /** Au moins deux périodes : avec une seule, il n'y a pas de ligne à tracer. */
  readonly series = input.required<{ debut: string; actifs: number }[]>();
  readonly titre = input.required<string>();

  protected readonly largeur = LARGEUR;
  protected readonly hauteur = HAUTEUR;
  protected readonly valeurs = computed(() => this.series().map((s) => s.actifs));
  protected readonly debuts = computed(() => this.series().map((s) => s.debut));
  protected readonly max = computed(() => Math.max(...this.valeurs(), 0));
  protected readonly points = computed(() => tracer(this.valeurs()));

  protected readonly description = computed(() => {
    const v = this.valeurs();
    const n = (x: number) => formatNumber(x, this.locale);
    return `De ${n(Math.min(...v))} à ${n(this.max())} actifs, ${n(v.at(-1) ?? 0)} sur la dernière période. Le détail est dans le tableau.`;
  });
}
