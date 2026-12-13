import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef, type RefObject } from 'react';
import { Animated, StyleSheet, View, type FlatListProps } from 'react-native';
import type { RoomEvent } from './partyApi';

type NativeView = ComponentRef<typeof View>;
type CellProps = ComponentProps<NonNullable<FlatListProps<RoomEvent>['CellRendererComponent']>>;

export const ChatGradientViewport = createContext<{ height: number; scrollY: Animated.Value } | null>(null);
const ChatGradientCellLayout = createContext<{
  ref: RefObject<NativeView | null>;
  frame?: { y: number; height: number };
} | null>(null);

export function ChatGradientCell({ children, onLayout, onFocusCapture, style }: CellProps) {
  const ref = useRef<NativeView>(null);
  const [frame, setFrame] = useState<{ y: number; height: number }>();
  const layout = useMemo(() => ({ ref, frame }), [frame]);

  return (
    <View ref={ref} collapsable={false} style={style} onFocusCapture={onFocusCapture} onLayout={(event) => {
      onLayout?.(event);
      const { y, height } = event.nativeEvent.layout;
      setFrame((current) => current?.y === y && current.height === height ? current : { y, height });
    }}>
      <ChatGradientCellLayout.Provider value={layout}>{children}</ChatGradientCellLayout.Provider>
    </View>
  );
}

function measureBubbleOffset(bubble: NativeView | null, cell: NativeView | null | undefined, onOffset: (offset: number) => void) {
  if (cell) bubble?.measureLayout(cell, (_x, y) => onOffset(y));
}

export function ChatBubbleGradient() {
  const viewport = useContext(ChatGradientViewport);
  const cell = useContext(ChatGradientCellLayout);
  const cellRef = cell?.ref;
  const frame = cell?.frame;
  const bubble = useRef<NativeView>(null);
  const [bubbleY, setBubbleY] = useState<number>();
  useLayoutEffect(() => {
    if (frame) measureBubbleOffset(bubble.current, cellRef?.current, setBubbleY);
  }, [cellRef, frame]);

  const height = viewport?.height ?? 0;
  const scrollY = viewport?.scrollY;
  // Inversion puts the cell's bottom at its logical offset from the viewport's bottom.
  const gradientTop = frame && bubbleY !== undefined ? frame.y + frame.height - height - bubbleY : 0;
  const translateY = useMemo(
    () => scrollY ? Animated.subtract(gradientTop, scrollY) : 0,
    [gradientTop, scrollY],
  );

  return (
    <View ref={bubble} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}
      onLayout={() => measureBubbleOffset(bubble.current, cellRef?.current, setBubbleY)}>
      {!!height && frame && bubbleY !== undefined && (
        <Animated.View style={[styles.gradient, { height, transform: [{ translateY }] }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gradient: {
    position: 'absolute', top: 0, left: 0, right: 0,
    backgroundImage: 'linear-gradient(180deg, #8c39ac 0%, #6846bd 53%, #4b54b9 100%)',
  },
});
