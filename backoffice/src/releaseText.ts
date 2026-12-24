export interface ReleaseUnit { commit: string | null; tag: string | null; runUrl: string | null; deployedAt: string | null }
export type Verdict =
  | { status: 'aws-v2-comparison'; changedFiles: number; aheadBy: number; compareUrl: string }
  | { status: 'unknown' };
export interface StoreVersion { version: string | null; status: string }
export interface ReleaseStatusResponse {
  local: boolean;
  checkedAt?: string;
  verdict?: Verdict;
  units?: Record<'server' | 'backoffice' | 'kafka' | 'redis', ReleaseUnit | null>;
  androidStore?: StoreVersion | null;
}

// 구버전의 출시 판정 응답은 비교 결과로 사용하지 않는다.
export function verdictText(verdict: Verdict | null | undefined) {
  if (verdict?.status !== 'aws-v2-comparison')
    return { title: 'AWS V2 기록 비교 불가', detail: '배포 태그나 GitHub 비교 결과를 확인하지 못했습니다.' };
  return {
    title: '이전 AWS V2 배포 기록과 main 비교',
    detail: verdict.changedFiles > 0
      ? `서버 실행 코드 변경이 최소 ${verdict.changedFiles}개 파일에서 확인됐습니다.`
      : '서버 실행 코드 변경이 없습니다.',
  };
}

// 시각은 KST(UTC+9)로 고정해 보여 준다. 해석할 수 없으면 null.
export function kst(value: string | null | undefined): string | null {
  const time = value ? Date.parse(value) : NaN;
  if (Number.isNaN(time)) return null;
  const d = new Date(time + 9 * 3600000).toISOString();
  return `${d.slice(0, 10)} ${d.slice(11, 16)} KST`;
}
