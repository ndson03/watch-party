import { Feather } from '@expo/vector-icons';
import { Animated, StyleSheet } from 'react-native';
import { LoadingIndicator } from './LoadingIndicator';
import { useTheme } from './theme';

export const pullRefreshThreshold = 72;

export function PullRefreshIndicator({ pull, refreshing, label }: {
  pull: Animated.Value;
  refreshing: boolean;
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <Animated.View pointerEvents="none" style={[styles.position, {
      opacity: refreshing ? 1 : pull.interpolate({ inputRange: [0, 28], outputRange: [0, 1], extrapolate: 'clamp' }),
      transform: [{
        translateY: refreshing ? 12 : pull.interpolate({
          inputRange: [0, pullRefreshThreshold, pullRefreshThreshold * 2],
          outputRange: [-20, 12, 24],
          extrapolate: 'clamp',
        }),
      }],
    }]}>
      <Animated.View style={[styles.badge, { backgroundColor: colors.accentSurface }]}>
        {refreshing ? <LoadingIndicator accessibilityLabel={label} /> : (
          <Animated.View style={{
            transform: [{
              rotate: pull.interpolate({
                inputRange: [0, pullRefreshThreshold],
                outputRange: ['0deg', '180deg'],
                extrapolate: 'clamp',
              }),
            }],
          }}>
            <Feather name="rotate-cw" size={20} color={colors.loading} accessible={false} />
          </Animated.View>
        )}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  position: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  badge: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
});
