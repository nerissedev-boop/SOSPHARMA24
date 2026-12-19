import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

type Props = {
  /** Valeur donnée par useFonduChangement, partagée par tous les blocs d'une même liste. */
  opacite: SharedValue<number>;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  testID?: string;
};

/** Bloc d'une liste qui suit le fondu de changement de filtre (chaque bloc a son style animé). */
export function Fondu({ opacite, style, children, testID }: Props) {
  const styleFondu = useAnimatedStyle(() => ({ opacity: opacite.get() }));
  return (
    <Animated.View style={[style, styleFondu]} testID={testID}>
      {children}
    </Animated.View>
  );
}
