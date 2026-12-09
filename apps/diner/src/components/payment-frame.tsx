import { WebView } from 'react-native-webview';

/** Native: the checkout page runs in a web view and reports back with postMessage. */
export function PaymentFrame({ url, onMessage }: { url: string; onMessage: (data: string) => void }) {
  return (
    <WebView
      source={{ uri: url }}
      onMessage={(e) => onMessage(e.nativeEvent.data)}
      style={{ flex: 1, backgroundColor: 'transparent' }}
      originWhitelist={['*']}
      javaScriptEnabled
      setSupportMultipleWindows={false}
    />
  );
}
