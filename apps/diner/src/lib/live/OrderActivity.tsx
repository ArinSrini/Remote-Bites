import { HStack, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';
import type { LiveOrderState } from './types';

/**
 * Remote Bites Live Activity. Runs in the widget runtime, so everything it needs
 * lives inside the function: no hooks, imports or outer variables.
 */
function OrderActivity(props: LiveOrderState, environment: LiveActivityEnvironment) {
  'widget';
  const yellow = environment.isLuminanceReduced ? '#FFFFFF' : '#FFC20E';
  const powder = '#DCE4F4';
  const muted = '#9097AD';
  const bar = [0, 1, 2, 3, 4].map((i) => (i < props.step ? '●' : i === props.step ? '◉' : '○')).join(' ');

  return {
    banner: (
      <VStack modifiers={[padding({ all: 16 })]}>
        <HStack>
          <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(yellow)]}>{`${props.status} · ${props.outlet}`}</Text>
        </HStack>
        <Text modifiers={[font({ size: 22, weight: 'bold' }), foregroundStyle(powder)]}>{`Ready ${props.readyAt}`}</Text>
        <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>{`Leave at ${props.leaveAt} · ${props.code}`}</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(yellow)]}>{bar}</Text>
      </VStack>
    ),
    compactLeading: <Text modifiers={[foregroundStyle(yellow)]}>{props.status}</Text>,
    compactTrailing: <Text modifiers={[foregroundStyle(powder)]}>{props.readyAt}</Text>,
    minimal: <Text modifiers={[foregroundStyle(yellow)]}>{props.readyAt}</Text>,
    expandedLeading: <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(yellow)]}>{props.status}</Text>,
    expandedTrailing: <Text modifiers={[font({ size: 15, weight: 'bold' }), foregroundStyle(powder)]}>{props.readyAt}</Text>,
    expandedBottom: <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>{`Leave at ${props.leaveAt} · ${props.outlet}`}</Text>,
  };
}

export default createLiveActivity('OrderActivity', OrderActivity);
