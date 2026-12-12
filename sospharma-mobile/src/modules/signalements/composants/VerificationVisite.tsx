import { useMutation } from '@tanstack/react-query';
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, AppState, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { donneesOuErreur, useReactionErreur } from '@/commun/api';
import { annoncer, t, useAnnonce, useVisite, vibrationSucces, type MoyenVisite, type Visite } from '@/commun/lib';
import { CIBLE_TACTILE, espacements, ombres, rayons, useTheme } from '@/commun/theme';
import { aDesReservesBas, Bouton, entreeQuestion, mesurerReserveBas, sortieQuestion, Texte, useBarreBas } from '@/commun/ui';

import { envoyerSignalement } from '../api';

/** Sans réponse, la question s'efface : elle ne doit pas rester sur l'écran de quelqu'un qui cherche. */
const DUREE_QUESTION_MS = 20_000;

/** Précisions lues par l'équipe dans le back-office, en français quelle que soit la langue de l'app. */
const PRECISIONS: Record<MoyenVisite, string> = {
  appel: 'Signalé depuis l’app : pas de réponse à un appel passé depuis l’app.',
  trajet: 'Signalé depuis l’app : trouvée fermée après un trajet.',
};

/**
 * Au retour dans l'app après un appel ou un trajet vers une pharmacie, une question en bas
 * d'écran : « Pharmacie de la Paix a répondu ? » (ou « était ouverte ? » après un trajet).
 * Elle se pose au-dessus de la barre d'onglets ou du pied fixe, jamais sur l'en-tête ni sur le
 * bouton retour. Elle ne bloque rien : elle s'efface au premier toucher ailleurs ou sur elle
 * (hors réponses), à un changement d'écran, à un nouvel appel ou au bout de 20 s (pas de délai
 * avec un lecteur d'écran, qui met plus de temps à l'atteindre). « Non » envoie un signalement.
 *
 * Posé une fois à la racine, autour de la navigation : `children` est la zone dont le moindre
 * toucher (appui, défilement) écarte la question.
 */
export function VerificationVisite({ children }: { children: ReactNode }) {
  const aDemander = useVisite((e) => e.aDemander);
  const retourDansLApp = useVisite((e) => e.retourDansLApp);
  const terminer = useVisite((e) => e.terminer);
  const reagir = useReactionErreur();
  // La visite voyage avec l'envoi : le bandeau disparaît avant que la requête parte.
  const envoi = useMutation({
    mutationFn: async ({ id, moyen }: Visite) =>
      donneesOuErreur(
        await envoyerSignalement(
          id,
          // Sans réponse au téléphone, rien ne dit que la pharmacie était fermée : motif « autre », précisé.
          { motif: moyen === 'appel' ? 'autre' : 'fermee', precisions: PRECISIONS[moyen] },
        ),
      ),
    onSuccess: () => {
      vibrationSucces();
      annoncer(t('visite.merciTexte'), { horsEcran: true });
    },
    onError: (erreur) => void reagir(erreur),
  });
  const etat = useRef(AppState.currentState);
  // Hauteur de la racine : la question se place en bas, au-dessus de ce qui y est posé (mesuré dans la fenêtre).
  const [hauteur, setHauteur] = useState(0);

  useEffect(() => {
    const abonnement = AppState.addEventListener('change', (suivant) => {
      if (etat.current !== 'active' && suivant === 'active') retourDansLApp();
      etat.current = suivant;
    });
    return () => abonnement.remove();
  }, [retourDansLApp]);

  // Changement d'écran : l'usager est passé à autre chose.
  const chemin = usePathname();
  const cheminPrecedent = useRef(chemin);
  useEffect(() => {
    if (chemin === cheminPrecedent.current) return;
    cheminPrecedent.current = chemin;
    terminer();
  }, [chemin, terminer]);

  useEffect(() => {
    if (!aDemander) return undefined;
    let annule = false;
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    void AccessibilityInfo.isScreenReaderEnabled().then((lecteur) => {
      if (!annule && !lecteur) minuteur = setTimeout(terminer, DUREE_QUESTION_MS);
    });
    return () => {
      annule = true;
      if (minuteur) clearTimeout(minuteur);
    };
  }, [aDemander, terminer]);

  const repondreNon = () => {
    if (aDemander) envoi.mutate(aDemander);
    terminer();
  };

  return (
    <View style={styles.flex} onLayout={(e) => setHauteur(e.nativeEvent.layout.height)}>
      <View style={styles.flex} onTouchStart={aDemander ? terminer : undefined}>
        {children}
      </View>
      {aDemander ? <QuestionVisite visite={aDemander} hauteurRacine={hauteur} onFermer={terminer} onNon={repondreNon} /> : null}
    </View>
  );
}

type PropsQuestion = {
  visite: Visite;
  hauteurRacine: number;
  /** « Oui », « Pas encore » ou un appui sur le bandeau : rien n'est envoyé. */
  onFermer: () => void;
  onNon: () => void;
};

function QuestionVisite({ visite, hauteurRacine, onFermer, onNon }: PropsQuestion) {
  const { couleurs: c, estNuit } = useTheme();
  const barreBas = useBarreBas();
  const reduit = useReducedMotion();
  const appel = visite.moyen === 'appel';
  const question = t(appel ? 'visite.questionAppel' : 'visite.questionTrajet', { nom: visite.nom });
  // Haut de la barre d'onglets ou du pied fixe ; `undefined` tant que la mesure n'est pas revenue.
  const [hautReserve, setHautReserve] = useState<number | null | undefined>(() => (aDesReservesBas() ? undefined : null));
  useEffect(() => {
    if (hautReserve !== undefined) return undefined;
    let annule = false;
    void mesurerReserveBas().then((haut) => {
      if (!annule) setHautReserve(haut);
    });
    return () => {
      annule = true;
    };
  }, [hautReserve]);
  // La question vient d'apparaître : TalkBack ne lirait pas une région « live » qui naît, on l'annonce partout.
  useAnnonce(hautReserve === undefined ? null : question, { horsEcran: true });
  if (hautReserve === undefined) return null;

  // Trajet : trois réponses de même largeur, sur une ligne sous la question.
  const styleReponse = appel ? styles.reponse : [styles.reponse, styles.reponseEtiree];
  const bas = (hautReserve !== null && hauteurRacine > 0 ? Math.max(hauteurRacine - hautReserve, 0) : barreBas) + espacements.m;
  const oui = (
    <Bouton
      libelle={t('visite.oui')}
      accessibilityLabel={t(appel ? 'visite.ouiAppelA11y' : 'visite.ouiTrajetA11y')}
      variante="clair"
      hauteur={CIBLE_TACTILE}
      onPress={onFermer}
      style={styleReponse}
      testID="visite-oui"
    />
  );
  // « Non » reste neutre : ce n'est ni une garde ni une urgence, et pas une faute de l'usager.
  const non = (
    <Bouton
      libelle={t('visite.non')}
      accessibilityLabel={t(appel ? 'visite.nonAppelA11y' : 'visite.nonTrajetA11y')}
      variante="secondaire"
      hauteur={CIBLE_TACTILE}
      onPress={onNon}
      style={styleReponse}
      testID="visite-non"
    />
  );

  return (
    <Animated.View entering={entreeQuestion(reduit)} exiting={sortieQuestion()} pointerEvents="box-none" style={[styles.position, { bottom: bas }]}>
      {/* Un appui sur le bandeau, hors des réponses, l'écarte aussi : les boutons, plus profonds, gardent leur appui. */}
      <Pressable // ui-check-ignore : fond du bandeau, hors du lecteur d'écran (les réponses sont les vrais boutons)
        accessible={false}
        onPress={onFermer}
        style={[styles.bandeau, appel ? styles.enLigne : styles.empile, { backgroundColor: c.carte }, estNuit ? null : ombres.carte]}
        testID="question-visite"
      >
        <Texte variante="corpsFort" style={appel ? styles.questionEnLigne : null}>
          {question}
        </Texte>
        <View style={styles.reponses}>
          {oui}
          {non}
          {/* Trajet : l'usager n'est peut-être pas encore arrivé ; rien n'est envoyé. */}
          {appel ? null : (
            <Bouton libelle={t('visite.pasEncore')} variante="secondaire" hauteur={CIBLE_TACTILE} onPress={onFermer} style={styleReponse} testID="visite-pas-encore" />
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  position: { position: 'absolute', left: espacements.m, right: espacements.m },
  bandeau: {
    gap: espacements.m,
    minHeight: CIBLE_TACTILE,
    borderRadius: rayons.surface,
  },
  // Appel : la question et les deux réponses sur une ligne ; texte agrandi, les réponses passent dessous.
  enLigne: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: espacements.s, paddingLeft: espacements.l, paddingRight: espacements.s },
  empile: { padding: espacements.m },
  questionEnLigne: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  reponses: { flexDirection: 'row', flexWrap: 'wrap', gap: espacements.s, flexGrow: 1, justifyContent: 'flex-end' },
  reponse: { minWidth: 72 },
  reponseEtiree: { flexGrow: 1, flexBasis: 0 },
});
