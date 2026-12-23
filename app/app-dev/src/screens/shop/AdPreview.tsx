import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C, Txt } from '@/design-system/patterns';
import { primitiveTokens as p } from '@/design-system/tokens';
import { watchTestAd } from './RewardAd';
import { AdRewardButton } from './RewardsPanel';

// 개발 빌드에서 상점 버튼과 SDK 콜백만 확인한다. 서버 보상판과 섬 통장은 건드리지 않는다.
export function AdPreview() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('테스트 광고는 물고기가 적립되지 않아요.');
  async function play() {
    setBusy(true);
    setStatus('광고를 불러오고 있어요.');
    try {
      const earned = await watchTestAd();
      setStatus(earned ? '시청 완료 · SDK 보상 이벤트 수신' : '보상을 받기 전에 종료했어요.');
    } catch (error) {
      setStatus(String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SafeAreaProvider>
      <View style={styles.screen}>
        <Txt kind="h">AdMob 테스트</Txt>
        <Txt>{status}</Txt>
        <AdRewardButton
          board={{
            day: '',
            count: 0,
            slots: [],
            attended: false,
            viewed: false,
            stored: 0,
            watched: false,
            adFish: 30,
            adCount: 0,
            adLimit: 5,
          }}
          busy={busy}
          watch={play}
        />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: C.paper,
    padding: p.space[6],
    gap: p.space[4],
  },
});
