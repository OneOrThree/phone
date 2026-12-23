/**
 * 섬 테마 보유·적용 훅 — 방문 상인(「받기」)과 회관 「섬 꾸미기」가 같이 쓴다. UI 는 이 파일 밖이다.
 *
 * - active 일 때 GET /me/inventory(내 보유·시즌 테마)를 읽고, withIsland 면 GET /islands/{id}/inventory(지금 외양·섬 공동
 *   보유)도 같이 읽는다. 개인 인벤토리는 SHOP_SYNC 로 state(islandThemes·seasonalIslandThemes)에 옮긴다.
 * - claim: POST /me/island-themes/{id}/claim(무료 지급). 응답 인벤토리를 SHOP_SYNC 로 옮긴다.
 * - apply: 섬 외양을 새로 읽어 그 version 을 expectedVersion 으로 PATCH /islands/{id}/appearance 한다. 이미 그 테마면
 *   PATCH 하지 않는다(남이 켠 테마와 같은 값을 다시 보내면 403).
 * - 쓰기는 의도(이름+본문)마다 멱등 키 하나를 쓰고 성공하면 놓는다 — 응답 유실 뒤 같은 본문 재시도는 같은 키로 간다.
 * - 계정·섬·active 가 바뀐 뒤 도착한 응답은 버린다. 쓰기는 서버에선 끝났어도 호출부에는 stale 오류(문구 없음)로 던진다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { staleSessionError, uuid } from '@/services/api/client';
import { sessionGeneration } from '@/services/api/session';
import {
  claimIslandTheme,
  getIslandInventory,
  getMyInventory,
  patchIslandAppearance,
  type IslandAppearance,
  type PersonalInventory,
  type SharedInventory,
} from '@/services/api/shop';
import { intentKeyPool } from '@/services/model';

export type IslandThemesStatus = 'idle' | 'loading' | 'ready' | 'error';

export function useIslandThemes({
  active,
  islandId,
  withIsland = false,
  dispatch,
}: {
  active: boolean;
  /** 서버 섬 UUID — 없으면 아무것도 부르지 않는다. */
  islandId: string | null;
  withIsland?: boolean;
  dispatch: (action: { type: string; [key: string]: unknown }) => void;
}) {
  const [shared, setShared] = useState<SharedInventory | null>(null);
  // 마지막으로 받은 내 인벤토리 — state 에도 옮기지만 화면은 방금 읽은 이 값을 바로 쓴다
  const [mine, setMine] = useState<PersonalInventory | null>(null);
  const [status, setStatus] = useState<IslandThemesStatus>('idle');
  const keys = useRef(intentKeyPool(uuid)).current;
  const mounted = useRef(false);
  // 범위(active·섬·계정)가 바뀔 때마다 올린다 — 그 전에 시작한 요청의 응답은 버린다.
  const epoch = useRef(0);
  const live = active && !!islandId;
  const generation = sessionGeneration();
  // 호출부가 매번 새 dispatch 를 넘겨도 읽기가 다시 돌지 않게 ref 로 쥔다.
  const sync = useRef(dispatch);
  sync.current = dispatch;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const alive = useCallback(
    (e: number, g: number) => mounted.current && e === epoch.current && g === sessionGeneration(),
    [],
  );

  const load = useCallback(async () => {
    if (!live || !islandId) return;
    const e = epoch.current,
      g = sessionGeneration();
    setStatus('loading');
    try {
      const [my, island] = await Promise.all([
        getMyInventory(),
        withIsland ? getIslandInventory(islandId) : Promise.resolve(null),
      ]);
      if (!alive(e, g)) return;
      sync.current({
        type: 'SHOP_SYNC',
        islandId,
        myInventory: my,
        ...(island ? { sharedInventory: island } : {}),
      });
      setMine(my);
      if (island) setShared(island);
      setStatus('ready');
    } catch {
      if (alive(e, g)) setStatus('error');
    }
  }, [alive, islandId, live, withIsland]);

  useEffect(() => {
    epoch.current += 1;
    setShared(null);
    setMine(null);
    setStatus('idle');
    if (live) void load();
  }, [live, islandId, generation, load]);

  /** 시즌 테마를 받는다(이미 가졌으면 서버가 그대로 성공시킨다). */
  const claim = useCallback(
    async (themeId: string): Promise<void> => {
      const e = epoch.current,
        g = sessionGeneration();
      const my = await claimIslandTheme(themeId, keys.key('claim', themeId));
      keys.release('claim', themeId);
      if (!alive(e, g)) throw staleSessionError();
      setMine(my);
      sync.current({ type: 'SHOP_SYNC', islandId, myInventory: my });
    },
    [alive, islandId, keys],
  );

  /** 이 섬에 테마를 켠다('default' = 기본 섬). 외양을 새로 읽은 version 으로 PATCH 한다. */
  const apply = useCallback(
    async (themeId: string): Promise<IslandAppearance> => {
      if (!live || !islandId) throw staleSessionError();
      const e = epoch.current,
        g = sessionGeneration();
      const fresh = await getIslandInventory(islandId);
      if (!alive(e, g)) throw staleSessionError();
      // 이미 그 테마면 보내지 않는다 — 남이 켠 테마와 같은 값을 다시 보내면 서버가 403 으로 거절한다.
      if (fresh.appearance.islandThemeId === themeId) {
        setShared(fresh);
        sync.current({ type: 'SHOP_SYNC', islandId, sharedInventory: fresh });
        return fresh.appearance;
      }
      const body = { islandThemeId: themeId, expectedVersion: fresh.appearance.version };
      const intent = JSON.stringify([islandId, body]);
      const next = await patchIslandAppearance(islandId, body, keys.key('appearance', intent));
      keys.release('appearance', intent);
      if (!alive(e, g)) throw staleSessionError();
      const island: SharedInventory = { ...fresh, appearance: next };
      setShared(island);
      sync.current({ type: 'SHOP_SYNC', islandId, sharedInventory: island });
      return next;
    },
    [alive, islandId, keys, live],
  );

  return { shared, mine, status, reload: load, claim, apply };
}
