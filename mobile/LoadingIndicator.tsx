import { ActivityIndicator, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from './theme';

export function LoadingIndicator({ size = 'small', accessibilityLabel, style, color }: {
  size?: 'small' | 'large';
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  color?: string;
}) {
  const { colors } = useTheme();
  return <ActivityIndicator size={size} color={color ?? colors.loading} accessibilityLabel={accessibilityLabel} style={style} />;
}
