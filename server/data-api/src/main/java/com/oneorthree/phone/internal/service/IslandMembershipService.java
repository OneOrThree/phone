package com.oneorthree.phone.internal.service;

import com.oneorthree.phone.appearance.service.AppearanceService;
import com.oneorthree.phone.construction.service.IslandFacilityQueryService;
import com.fasterxml.jackson.databind.JsonNode;
import com.oneorthree.phone.common.support.BannedWords;
import com.oneorthree.phone.group.exception.GroupErrorCode;
import com.oneorthree.phone.group.exception.GroupException;
import com.oneorthree.phone.group.repository.GroupMemberRepository;
import com.oneorthree.phone.group.repository.GroupQueryService;
import com.oneorthree.phone.group.repository.GroupRepository;
import com.oneorthree.phone.group.repository.IslandArrivalRepository;
import com.oneorthree.phone.group.repository.IslandJoinRequestRepository;
import com.oneorthree.phone.group.repository.IslandJoinRequestRepository.JoinRequestRef;
import com.oneorthree.phone.group.repository.UserIslandContextRepository;
import com.oneorthree.phone.group.repository.domain.Group;
import com.oneorthree.phone.group.repository.domain.GroupLeaveReason;
import com.oneorthree.phone.group.repository.domain.GroupMember;
import com.oneorthree.phone.group.repository.domain.GroupMemberRole;
import com.oneorthree.phone.group.repository.domain.IslandArrival;
import com.oneorthree.phone.group.repository.domain.IslandJoinRequest;
import com.oneorthree.phone.group.repository.domain.UserIslandContext;
import com.oneorthree.phone.group.service.GroupMembershipMutationLocks;
import com.oneorthree.phone.group.service.IslandArrivalEvents;
import com.oneorthree.phone.group.service.IslandMembershipEvents;
import com.oneorthree.phone.group.service.IslandStateEvents;
import com.oneorthree.phone.group.service.UserIslandContextLockService;
import com.oneorthree.phone.internal.dto.CreateIslandCommandRequest;
import com.oneorthree.phone.internal.dto.CurrentIslandView;
import com.oneorthree.phone.internal.dto.IslandArrivalView;
import com.oneorthree.phone.internal.dto.IslandCreatedView;
import com.oneorthree.phone.internal.dto.IslandDetailView;
import com.oneorthree.phone.internal.dto.IslandDiscoverPageView;
import com.oneorthree.phone.internal.dto.IslandSearchPageView;
import com.oneorthree.phone.internal.dto.IslandSummaryView;
import com.oneorthree.phone.internal.dto.IslandViewResponse;
import com.oneorthree.phone.internal.dto.MyIslandsView;
import com.oneorthree.phone.magazine.exception.MagazineErrorCode;
import com.oneorthree.phone.magazine.exception.MagazineException;
import com.oneorthree.phone.magazine.repository.IslandPromotionRepository;
import com.oneorthree.phone.magazine.repository.domain.IslandPromotion;
import com.oneorthree.phone.outbox.dto.EventEnvelope;
import com.oneorthree.phone.outbox.dto.PublicCommandRequest;
import com.oneorthree.phone.outbox.dto.PublicCommandResult;
import com.oneorthree.phone.outbox.service.PublicCommandService;
import com.oneorthree.phone.user.repository.UserQueryService;
import com.oneorthree.phone.user.repository.domain.User;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * 섬 생성·조회·탐색·현재 섬 이동 (GROMO-1759) — 섬 소속 LLD §3.1~§3.6 의 6종.
 *
 * <p>「섬」은 저장 계층의 {@code islands} 다. 별도 테이블을 만들지 않는다(PRD 목적과 범위).
 *
 * <p><b>잠금 순서</b> 는 {@code UserIslandContextLockService} 가 고정한 {@code users/context →
 * islands → memberships} 다(LLD §4). 쓰기 경로는 먼저 {@code getCallerForUpdate} 로 users 행을 배타로
 * 잡고 그 위에서 context 를 잠근다 — 컨텍스트 잠금 계약이 {@code User} 파라미터로 그 선행 조건을
 * 표현한다. 가입·탈퇴도 같은 잠금 순서를 사용한다.
 *
 * <p><b>이 티켓이 배선하는 구멍</b>: GROMO-1907 이 {@code user_island_contexts} 와 잠금만 만들고
 * 이동을 되돌려 놨고, GROMO-1764 의 집중 시작은 현재 섬이 맞지 않으면 거절한다. 즉 지금까지
 * {@code currentIslandId} 를 <b>쓰는 코드가 하나도 없어</b> 집중 시작이 성공할 수 없었다. 여기의
 * create/switch 가 그 유일한 writer 다.
 */
@Service
@Slf4j
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class IslandMembershipService {

    private static final String ROLE_HOST = "host";
    private static final String ROLE_MEMBER = "member";

    private final UserQueryService userQueryService;
    private final GroupQueryService groupQueryService;
    private final UserIslandContextLockService userIslandContextLockService;
    private final UserIslandContextRepository userIslandContextRepository;
    private final GroupRepository groupRepository;
    private final GroupMemberRepository groupMemberRepository;
    private final IslandJoinRequestRepository joinRequestRepository;
    private final GroupMembershipMutationLocks membershipLocks;
    private final IslandMembershipEvents membershipEvents;
    private final IslandStateEvents islandStateEvents;
    private final IslandArrivalEvents islandArrivalEvents;
    private final PublicCommandService publicCommands;
    private final IslandFacilityQueryService facilityQueries;
    private final IslandMovementGuards movementGuards;
    private final BannedWords bannedWords;
    private final IslandArrivalRepository arrivals;
    private final IslandPromotionRepository promotions;
    /** 섬 요약·상세의 지금 켜진 섬 테마(V18) — 구경 온 사람도 같은 테마로 섬을 그린다. */
    private final AppearanceService appearances;
    /** 도착 시각을 찍는 시계 (GROMO-2260) — 테스트가 {@code @MockitoBean Clock} 으로 고정한다. */
    private final Clock clock;
    private final OnboardingIslandService onboardingIslands;

    // ---------------------------------------------------------------- §3.1 create

    /**
     * 섬을 만들고 생성자를 방장으로 앉힌 뒤 현재 섬을 새 섬으로 옮긴다 (LLD §3.1).
     *
     * <p>진행 중 집중 세션이 있으면 409 다. 「생성으로 이동 가드를 우회하지 못하게」라는 §3.1 의
     * 요구를 그대로 옮긴 것이고, 검사에는 GROMO-1764 의 집중 시작이 쓰는 <b>같은</b> 저장소 메서드를
     * 쓴다 — 두 경로가 다른 기준으로 "진행 중"을 판단하면 한쪽으로 빠져나갈 수 있다.
     */
    @Transactional
    public IslandCreatedView create(UUID userId, CreateIslandCommandRequest request, UUID idempotencyKey) {
        String intro = request.intro() == null ? "" : request.intro();
        PublicCommandRequest command = new PublicCommandRequest(userId, "POST:/islands:" + userId,
                idempotencyKey, InternalJson.tree(Map.of("name", request.name(), "intro", intro,
                        "approvalRequired", request.approvalRequired(),
                        "maxMembers", request.maxMembersOrDefault())));
        JsonNode data = publicCommands.run(command,
                () -> userQueryService.getCallerForUpdate(userId),
                ignored -> userQueryService.getCallerForUpdate(userId),
                () -> {
                    User user = userQueryService.getCallerForUpdate(userId);
                    UserIslandContext context = userIslandContextLockService.lock(user);
                    movementGuards.requireNoLiveFocusSession(user);
                    movementGuards.requireDepartureUnlocked(context);
                    movementGuards.requireJoinedIslandLimit(user);
                    // 섬 이름·소개는 섬에 들어온 모든 사람이 보므로 같은 금칙어 규칙을 적용한다.
                    bannedWords.requireClean(request.name(), intro);

                    Group island = groupRepository.save(Group.builder()
                            .name(request.name())
                            .description(intro)
                            .maxMembers(request.maxMembersOrDefault())
                            .isPrivate(false)
                            .approvalRequired(request.approvalRequired())
                            .build());
                    groupMemberRepository.save(GroupMember.builder()
                            .user(user).group(island).role(GroupMemberRole.OWNER).build());
                    // 섬 생성과 함께 0원 공동 지갑·빈 건설 상태(GROMO-1767)와 완공 마을회관을 만든다 — 항해 정착과
                    // 같은 시드다(GROMO-2763). 회관 없이 생긴 섬은 건물 트리의 뿌리가 없어 아무것도 지을 수 없다.
                    onboardingIslands.seedNewIsland(island.getId(), userId, clock.instant());
                    context.moveTo(island.getId());
                    // 만든 섬에서 출발한다 — 처음부터 «가 본 섬» 이다(GROMO-2260).
                    arrivals.recordArrival(userId, island.getId(), clock.instant(), true);

                    EventEnvelope created = islandStateEvents.created(island.getId(), userId);
                    EventEnvelope members = membershipEvents.changed(island.getId(), userId, "MEMBER_ADDED", userId);
                    IslandCreatedView view = new IslandCreatedView(
                            island.getId(), IslandSummaries.STATUS_ACTIVE, ROLE_HOST, island.getId());
                    return new PublicCommandResult(201,
                            InternalJson.tree(view), InternalJson.tree(List.of(created, members)));
                }).value().data();
        return InternalJson.decode(data, IslandCreatedView.class);
    }

    // ---------------------------------------------------------------- §3.6 switch

    /**
     * 현재 섬을 옮긴다 (LLD §3.6).
     *
     * <p><b>같은 섬 PUT 은 상태확인</b> 이다 — 세션 가드보다 먼저 빠져나가고 이벤트도 membership 도
     * 만들지 않는다. 실질 이동이 없는 요청을 «진행 중 세션» 으로 막으면 집중 중에 현재 섬을 다시
     * 확인하는 것만으로 409 가 나서 앱이 자기 상태를 읽지 못한다.
     *
     * <p>상태확인이라도 <b>멤버십은 다시 본다</b> — 강퇴된 뒤 같은 섬으로 PUT 하면 200 이 아니라 403 이다
     * (저장된 현재 섬은 강퇴로 비워지지 않는다, {@link #liveCurrentIsland}). 그래서 «같은 섬» 판정을 그룹
     * 잠금과 활성 membership 확인 <b>뒤</b> 에 둔다 — 잠금 순서(users/context → islands → memberships)도
     * 그 자리라야 지켜진다.
     */
    @Transactional
    public CurrentIslandView switchCurrentIsland(UUID userId, UUID islandId, UUID idempotencyKey) {
        PublicCommandRequest command = new PublicCommandRequest(userId, "PUT:/me/current-island:" + userId,
                idempotencyKey, InternalJson.tree(Map.of("islandId", islandId.toString())));
        JsonNode data = publicCommands.run(command,
                () -> userQueryService.getCallerForUpdate(userId),
                ignored -> userQueryService.getCallerForUpdate(userId),
                () -> {
                    User user = userQueryService.getCallerForUpdate(userId);
                    UserIslandContext context = userIslandContextLockService.lock(user);
                    membershipLocks.lockGroup(islandId);
                    Group island = groupQueryService.getGroup(islandId);
                    IslandMovementGuards.requireAlive(island);
                    groupMemberRepository.findActiveByUserIdAndGroupIdForShare(userId, islandId)
                            .orElseThrow(() -> new GroupException(GroupErrorCode.MEMBER_ONLY));
                    if (islandId.equals(context.getCurrentIslandId())) {
                        // 상태확인 — 위의 생존·멤버십 검사는 통과했고, 이동이 없으니 세션 가드는 걸지 않는다.
                        return new PublicCommandResult(200,
                                InternalJson.tree(new CurrentIslandView(islandId)),
                                InternalJson.tree(List.of()));
                    }
                    // 즉시 이동은 가 본 섬으로만 된다(GROMO-2260) — 망원경에서 가입만 한 섬은 먼저 항해해야 한다.
                    if (!arrivals.existsByUserIdAndIslandId(userId, islandId)) {
                        throw new GroupException(GroupErrorCode.ISLAND_NOT_ARRIVED);
                    }
                    movementGuards.requireNoLiveFocusSession(user);
                    movementGuards.requireDepartureUnlocked(context);

                    context.moveTo(islandId);
                    // «최근 머문» 축 — 나가기·강퇴 뒤 다음 위치가 이 값으로 고른다.
                    arrivals.recordArrival(userId, islandId, clock.instant(), true);
                    // 개인 선택 변경은 가입/이탈이 아니다 — island.members.updated 로 방송하지 않는다(§3.6).
                    return new PublicCommandResult(200,
                            InternalJson.tree(new CurrentIslandView(islandId)),
                            InternalJson.tree(List.of()));
                }).value().data();
        return InternalJson.decode(data, CurrentIslandView.class);
    }

    // ---------------------------------------------------------------- 도착 (GROMO-2260)

    /**
     * 섬에 도착했다 — 항해(망원경)·방문이 끝난 자리에서 앱이 부른다 (섬 외부 계약 §1).
     *
     * <p>주민이면 현재 섬도 옮긴다 — 다른 섬으로 옮기는 것이라 즉시 이동과 같은 이동 가드(집중 세션·출발 섬
     * 전망대)를 건다. 비주민(방문)은 기록만 남긴다. 비공개 섬의 비주민은 존재를 숨겨 404 다.
     *
     * <p><b>명령 키 receipt 로 묶는다</b> — {@link #switchCurrentIsland} 와 같은 흐름이다. 도착은 현재 섬을
     * 옮기므로, 늦게 도착한 옛 요청의 재시도가 그 사이 다른 섬으로 간 사람을 지난 목적지로 되돌리거나 집중 중
     * 409 로 실패하면 안 된다. 같은 키의 재시도는 처음 결과를 그대로 재생하고 다시 옮기지 않는다.
     */
    @Transactional
    public IslandArrivalView arrive(UUID userId, UUID islandId, UUID idempotencyKey) {
        PublicCommandRequest command = new PublicCommandRequest(userId,
                "POST:/islands/" + islandId + "/arrivals:" + userId, idempotencyKey, InternalJson.tree(Map.of()));
        JsonNode data = publicCommands.run(command,
                () -> userQueryService.getCallerForUpdate(userId),
                ignored -> userQueryService.getCallerForUpdate(userId),
                () -> arrival(userId, islandId)).value().data();
        return InternalJson.decode(data, IslandArrivalView.class);
    }

    /**
     * 잡지 홍보 칸에서 그 섬으로 항해 없이 바로 간다 (GROMO-2902). 판정·이동 가드·응답은 {@link #arrive} 와 같다 — 주민이면
     * 현재 섬을 옮기고, 방문자(강퇴된 섬 포함, GROMO-2315)는 도착만 남긴다. 누구나 가입 섬이어도 가입하지 않는다.
     *
     * <p>칸은 독자에게 보이는 칸이어야 한다({@link IslandPromotion#isShown} — 발행됐고 신고 숨김·운영 내림이 아니다). 아니면
     * 404 {@code PROMOTION_NOT_FOUND} 다. 칸 판정도 receipt 안에 있어 같은 키의 재시도는 그 사이 칸이 내려가도 처음 결과를
     * 재생한다. receipt 의 operation 에 홍보 id 가 남아 «잡지 경유 도착» 을 센다(잡지 운영 런북 §5).
     */
    @Transactional
    public IslandArrivalView arriveFromMagazine(UUID userId, UUID promotionId, UUID idempotencyKey) {
        PublicCommandRequest command = new PublicCommandRequest(userId,
                "POST:/me/magazine/promotions/" + promotionId + "/arrivals:" + userId, idempotencyKey,
                InternalJson.tree(Map.of()));
        JsonNode data = publicCommands.run(command,
                () -> userQueryService.getCallerForUpdate(userId),
                ignored -> userQueryService.getCallerForUpdate(userId),
                () -> arrival(userId, promotions.findById(promotionId).filter(IslandPromotion::isShown)
                        .orElseThrow(() -> new MagazineException(MagazineErrorCode.PROMOTION_NOT_FOUND))
                        .getIslandId())).value().data();
        return InternalJson.decode(data, IslandArrivalView.class);
    }

    /** 도착 명령 본문 — {@link #arrive}·{@link #arriveFromMagazine} 가 같은 판정·가드·이벤트를 쓴다. */
    private PublicCommandResult arrival(UUID userId, UUID islandId) {
        User user = userQueryService.getCallerForUpdate(userId);
        UserIslandContext context = userIslandContextLockService.lock(user);
        membershipLocks.lockGroup(islandId);
        Group island = groupQueryService.findGroup(islandId)
                .orElseThrow(() -> new GroupException(GroupErrorCode.GROUP_NOT_FOUND));
        IslandMovementGuards.requireAlive(island);
        boolean settled = onboardingIslands.settleAtArrival(user, island, context);
        Optional<GroupMember> membership =
                groupMemberRepository.findActiveByUserIdAndGroupIdForShare(userId, islandId);
        boolean member = membership.isPresent();
        if (!member && island.isPrivate()) {
            throw new GroupException(GroupErrorCode.GROUP_NOT_FOUND);
        }
        if (member && !islandId.equals(context.getCurrentIslandId())) {
            movementGuards.requireNoLiveFocusSession(user);
            movementGuards.requireDepartureUnlocked(context);
            context.moveTo(islandId);
        }
        Instant arrivedAt = clock.instant();
        // 현 가입 이후 주민으로서 처음인가 (GROMO-2302) — 덮기 전에 «주민으로서 마지막 도착» 을 현 멤버십
        // 시작과 비교한다. 재가입하면 옛 값이 새 시작보다 일러 다시 첫 도착이다. 방문자는 언제나 아니다.
        boolean first = member && arrivals.findById(new IslandArrival.Key(userId, islandId))
                .map(IslandArrival::getMemberArrivedAt)
                .map(at -> at.isBefore(membership.get().membershipStartedAt()))
                .orElse(true);
        arrivals.recordArrival(userId, islandId, arrivedAt, member);

        String membershipStatus = IslandSummaries.STATUS_ACTIVE;
        if (!member) {
            JoinRequestRef latest = latestRequests(userId, List.of(islandId)).get(islandId);
            membershipStatus = IslandSummaries.statusOf(false, latest);
        }
        IslandArrivalView view = new IslandArrivalView(islandId, !first, membershipStatus,
                member ? islandId : liveCurrentIsland(userId), null);
        // 도착은 가입·이탈이 아니다 — island.members.updated 로 방송하지 않는다(switch 와 같다). 주민 첫
        // 도착만 그 섬 events 채널에 소식 하나를 낸다(GROMO-2302). receipt 에도 담아 재생이 같은 봉투를 돌려준다.
        List<EventEnvelope> events = new ArrayList<>();
        if (settled) {
            events.add(islandStateEvents.created(islandId, userId));
            events.add(membershipEvents.changed(islandId, userId, "MEMBER_ADDED", userId));
        }
        if (first) {
            events.addAll(islandArrivalEvents.arrived(islandId, user, arrivedAt));
        }
        return new PublicCommandResult(200, InternalJson.tree(view), InternalJson.tree(events));
    }

    // ---------------------------------------------------------------- §3.4 island

    /**
     * 섬 하나를 본다 (LLD §3.4). 활성 주민이면 상세, 비소속이면 공개 요약이다.
     *
     * <p>범위는 <b>오직 DB 상태</b> 로 정한다. 이 서명에는 {@code role}·{@code isMember} 같은 입력이
     * 아예 없고 주체는 {@code InternalAuthFilter} 가 검증한 값만 들어온다 — "X-User-Id·role·isMember
     * query/header 로 분기를 고를 수 없다"(§3.4)를 «받지 않는 것» 으로 보장한다.
     */
    public IslandViewResponse view(UUID islandId, UUID viewerUserId) {
        // 호출자 검증이 그룹 조회보다 먼저다(GROMO-1247 계약) — 탈퇴 계정이 섬 존재 여부를 떠보지 못한다.
        User viewer = userQueryService.getCaller(viewerUserId);
        Group island = groupQueryService.findGroup(islandId)
                .orElseThrow(() -> new GroupException(GroupErrorCode.GROUP_NOT_FOUND));
        IslandMovementGuards.requireAlive(island);

        Optional<GroupMember> membership = groupMemberRepository.findByUserAndGroup(viewer, island);
        int memberCount = memberCountOf(islandId);
        if (membership.isEmpty()) {
            if (island.isPrivate()) {
                // 비공개 섬의 ID 직접 조회 — 404 로 숨기지 않고 403 이다(§3.4).
                throw new GroupException(GroupErrorCode.MEMBER_ONLY);
            }
            IslandJoinRequest latest = joinRequestRepository
                    .findLatestByIslandIdAndApplicantId(
                            islandId, viewerUserId, PageRequest.of(0, 1))
                    .stream().findFirst().orElse(null);
            String membershipStatus = latest != null && latest.isPending()
                    ? IslandSummaries.STATUS_PENDING : IslandSummaries.STATUS_NONE;
            boolean kicked = groupMemberRepository.findAnyByUserAndGroup(viewer, island)
                    .map(GroupMember::isKicked).orElse(false);
            return IslandViewResponse.ofVisitor(IslandSummaries.of(
                    island, kicked, memberCount, membershipStatus,
                    latest == null ? null : latest.getId(),
                    arrivals.existsByUserIdAndIslandId(viewerUserId, islandId),
                    appearances.islandThemeOf(islandId)),
                    facilityQueries.completedBuildings(islandId));
        }
        return IslandViewResponse.ofMember(new IslandDetailView(
                island.getId(), island.getName(), IslandSummaries.introOf(island),
                IslandSummaries.visibilityOf(island),
                island.isApprovalRequired(), memberCount, island.getMaxMembers(),
                IslandSummaries.STATUS_ACTIVE, null, appearances.islandThemeOf(islandId),
                roleOf(membership.get()), island.getVersion() == null ? 0L : island.getVersion(),
                IslandSummaries.greetingOf(island), island.getGreeting() == null),
                facilityQueries.completedBuildings(islandId));
    }

    // ---------------------------------------------------------------- §3.5 memberships

    /**
     * 내 섬 목록 (LLD §3.5). 소속 상한 3 이라(GROMO-2260) 페이지가 없다.
     *
     * <p>현재 섬이 없으면 «왜 없는지»({@code lossReason})를 함께 싣는다 (GROMO-2038) — 앱이 「처음
     * 왔다」와 「방금 잃었다」를 같은 빈 화면으로 보여 주지 않게 하려는 것이다. 사유를 <b>읽기만</b>
     * 한다 — 강퇴는 다른 소속이 남아 있어도 현재 섬을 비우고 {@code KICKED} 를 남긴다(GROMO-2315). 쓰는 쪽은
     * {@code UserIslandContextRecovery#onMembershipRevoked} 하나다.
     */
    public MyIslandsView myIslands(UUID userId) {
        userQueryService.getCaller(userId);
        List<Group> islands = groupMemberRepository.findActiveMembershipsByUserId(userId).stream()
                // 정렬은 membership 생성시각+id 로 안정화한다(§3.5).
                .sorted(Comparator.comparing(GroupMember::getCreatedAt).thenComparing(GroupMember::getId))
                .map(GroupMember::getGroup)
                .filter(IslandMovementGuards::isAlive)
                .toList();
        List<UUID> ids = islands.stream().map(Group::getId).toList();
        Map<UUID, Integer> counts = memberCountsOf(ids);
        Map<UUID, JoinRequestRef> latest = latestRequests(userId, ids);
        Set<UUID> arrived = arrivedAmong(userId, ids);
        Map<UUID, String> themes = appearances.islandThemesOf(ids);
        List<IslandSummaryView> items = islands.stream()
                // 활성 소속 섬이라 강퇴 이력이 없다.
                .map(island -> IslandSummaries.of(island, false, counts.getOrDefault(island.getId(), 0),
                        IslandSummaries.STATUS_ACTIVE,
                        latest.containsKey(island.getId()) ? latest.get(island.getId()).getRequestId() : null,
                        arrived.contains(island.getId()), themes.get(island.getId())))
                .toList();
        UUID current = liveCurrentIsland(userId);
        // 「현재 섬이 있으면 상실 사유는 없다」 — V84 의 CHECK 와 같은 불변이라 사유를 읽지도 않는다.
        // 저장값이 있는데 «죽은» 섬이라 접힌 경우(위 liveCurrentIsland)도 저장된 사유는 null 이다.
        GroupLeaveReason lossReason = current != null ? null
                : userIslandContextRepository.findById(userId)
                        .map(UserIslandContext::getLossReason).orElse(null);
        return new MyIslandsView(items, current, lossReason);
    }

    // ---------------------------------------------------------------- §3.2 islands

    /**
     * 이름 검색 (LLD §3.2). public·생존 섬만, 커서 페이징.
     *
     * <p><b>전망대 가드</b> 가 걸린다 — 첫 소속 탐색은 discover 를 쓰므로 이 검색의 시설 가드를 풀어
     * 우회시키지 않는다(§3.2). 지금 실제로 무엇까지 검사되는지는
     * {@link IslandMovementGuards#requireObservatoryUnlocked} 의 javadoc 에 적어 뒀다.
     *
     * <p>코드 정확매칭 분기는 <b>켜지 않았다</b>. §3.2 가 "이 흐름은 IM-D01 의 코드/slug 관계 결정 후
     * 활성화한다"고 했고 PRD 는 "미답은 승인으로 간주하지 않는다"고 못 박았다. 그래서 {@code q} 는
     * 이름으로만 쓰이고, 초대 코드처럼 생긴 입력도 이름 검색으로만 처리한다.
     */
    public IslandSearchPageView search(UUID userId, String q, UUID cursorIslandId, int limit) {
        User user = userQueryService.getCaller(userId);
        requireObservatory(user);

        String cursor = cursorIslandId == null ? null : cursorIslandId.toString();
        List<UUID> ids = (q == null || q.isBlank())
                ? groupRepository.findRecentPublicIslandIds(cursor, limit)
                : groupRepository.searchPublicIslandIdsByName(q, cursor, limit);
        return new IslandSearchPageView(summariesOf(userId, ids), nextIdOf(ids, limit));
    }

    // ---------------------------------------------------------------- §3.3 discover

    /**
     * 첫 소속 탐색 (LLD §3.3). 전망대 가드가 <b>없다</b> — 아직 섬이 없는 사람을 위한 경로다.
     *
     * <p>후보 조건은 공개·미소속·미종료·미삭제·실제 가입 가능 정원이다. 강퇴된 섬도 후보다 — 그 사람의 가입은
     * 승인 대기 신청이 된다(GROMO-2315). 승인제도 후보에 포함한다. {@code approvalRequired} 로 즉시 가입과 가입
     * 신청을 구분하며, 신청 자체가 불가능한 후보를 보여 주지 않도록 정원을 SQL 에서 함께 건다.
     *
     * <p>탐색 세션이 시작된 <b>뒤에 생긴</b> 섬도 뒷 페이지에 노출된다 — 매 페이지 후보를 다시 조회하고
     * 순서가 {@code md5(seed || id)} 라 그 값이 경계보다 크면 실린다. 의도적이다: 후보 집합을 세션 시작
     * 시점에 동결하려면 서버 세션 테이블이 필요하고, PRD 는 동결 여부를 명시하지 않았다(제품 결정 대기).
     */
    public IslandDiscoverPageView discover(UUID userId, String seed, String afterHandle, int limit) {
        userQueryService.getCaller(userId);
        List<UUID> ids = groupRepository.findDiscoverableIslandIds(
                userId.toString(), seed, afterHandle, limit);
        UUID last = nextIdOf(ids, limit);
        return new IslandDiscoverPageView(summariesOf(userId, ids),
                last == null ? null : handle(seed, last));
    }

    /**
     * 발견 순서를 만드는 셔플 핸들 — Postgres 의 {@code md5(seed || id::text)} 와 <b>같은 값</b> 이어야
     * 한다. {@code uuid::text} 와 {@link UUID#toString()} 이 둘 다 소문자 표준형이라 일치한다.
     */
    static String handle(String seed, UUID islandId) {
        try {
            byte[] digest = MessageDigest.getInstance("MD5")
                    .digest((seed + islandId).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(32);
            for (byte value : digest) {
                hex.append(Character.forDigit((value >> 4) & 0xF, 16));
                hex.append(Character.forDigit(value & 0xF, 16));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("MD5 를 초기화할 수 없습니다", e);
        }
    }

    /** 페이지를 가득 채웠을 때만 다음 경계가 있다 — 덜 찼으면 소진이라 {@code nextCursor} 가 null 이다. */
    private static UUID nextIdOf(List<UUID> ids, int limit) {
        return ids.size() < limit || ids.isEmpty() ? null : ids.get(ids.size() - 1);
    }

    // ---------------------------------------------------------------- 가드

    /**
     * 검색 진입 가드 — 현재 섬과 그 섬의 전망대가 필요하다(LLD §3.2).
     *
     * <p>저장값이 아니라 {@link #liveCurrentIsland} 를 본다. 강퇴·탈퇴는 컨텍스트를 비우지 않으므로
     * 저장값만 믿으면 «죽은 현재 섬» 으로 활성 소속이 하나도 없는 사용자가 전역 검색을 연다.
     */
    private void requireObservatory(User user) {
        UUID current = liveCurrentIsland(user.getId());
        if (current == null) {
            throw new GroupException(GroupErrorCode.OBSERVATORY_LOCKED);
        }
        movementGuards.requireObservatoryUnlocked(current);
    }

    // ---------------------------------------------------------------- 매핑

    private UUID storedCurrentIsland(UUID userId) {
        return userIslandContextRepository.findById(userId)
                .map(UserIslandContext::getCurrentIslandId)
                .orElse(null);
    }

    /**
     * 저장된 현재 섬이 «지금도 활성·생존 소속» 일 때만 그 id 를 준다 (LLD §3.5) — 아니면 «현재 섬 없음» 이다.
     *
     * <p>강퇴·탈퇴는 membership 만 비활성화하고 컨텍스트를 비우지 않는다 — 비우는 쓰기가 곧 IM-D06 이
     * 관장하는 «현재 섬 상실» 이라 이 티켓이 일부러 넣지 않았다. 그래서 저장값을 그대로 믿으면 죽은
     * 현재 섬이 검색 가드를 통과시키고 목록에 현재 섬으로 보인다. 읽기 경로(검색 가드·내 섬 목록)는
     * 전부 이 술어를 쓰고, 쓰기 경로({@link #switchCurrentIsland})는 같은 두 조건(활성 membership +
     * 생존)을 잠금 아래에서 직접 확인한다. 저장값을 null 로 «쓰지는» 않는다.
     */
    private UUID liveCurrentIsland(UUID userId) {
        UUID stored = storedCurrentIsland(userId);
        if (stored == null) {
            return null;
        }
        boolean live = groupMemberRepository.findActiveMembershipsByUserId(userId).stream()
                .map(GroupMember::getGroup)
                .anyMatch(island -> island.getId().equals(stored) && IslandMovementGuards.isAlive(island));
        return live ? stored : null;
    }

    private List<IslandSummaryView> summariesOf(UUID userId, List<UUID> orderedIds) {
        if (orderedIds.isEmpty()) {
            return List.of();
        }
        Map<UUID, Group> byId = groupRepository.findAllById(orderedIds).stream()
                .collect(Collectors.toMap(Group::getId, island -> island));
        Map<UUID, Integer> counts = memberCountsOf(orderedIds);
        Set<UUID> mine = new HashSet<>(groupMemberRepository.findActiveGroupIdsByUserId(userId));
        Map<UUID, JoinRequestRef> latest = latestRequests(userId, orderedIds);
        Set<UUID> arrived = arrivedAmong(userId, orderedIds);
        // 강퇴된 섬도 후보다(GROMO-2315) — 그 섬은 이 사람에게 승인제로 보인다. 섬마다 묻지 않고 한 번에 읽는다.
        Set<UUID> kicked = new HashSet<>(groupMemberRepository.findKickedGroupIdsByUserId(userId));
        Map<UUID, String> themes = appearances.islandThemesOf(orderedIds);
        List<IslandSummaryView> items = new ArrayList<>(orderedIds.size());
        for (UUID id : orderedIds) {
            Group island = byId.get(id);
            if (island != null) {
                JoinRequestRef ref = latest.get(id);
                items.add(IslandSummaries.of(island, kicked.contains(id), counts.getOrDefault(id, 0),
                        IslandSummaries.statusOf(mine.contains(id), ref),
                        ref == null ? null : ref.getRequestId(), arrived.contains(id), themes.get(id)));
            }
        }
        return items;
    }

    /** 후보 중 본인이 가 본 섬 — 요약의 {@code arrivedBefore} 를 한 번에 채운다(GROMO-2260). */
    private Set<UUID> arrivedAmong(UUID userId, Collection<UUID> islandIds) {
        if (islandIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(arrivals.findArrivedIslandIdsAmong(userId, islandIds));
    }

    /** «본인 최신 신청» 일괄 해석 — 요약을 만드는 경로가 섬마다 쿼리를 내지 않게 한 번에 묶는다. */
    private Map<UUID, JoinRequestRef> latestRequests(UUID userId, Collection<UUID> islandIds) {
        if (islandIds.isEmpty()) {
            return Map.of();
        }
        return IslandSummaries.latestByIsland(
                joinRequestRepository.findRefsByApplicantIdAndIslandIds(userId, islandIds));
    }

    private static String roleOf(GroupMember member) {
        return member.getRole() == GroupMemberRole.OWNER ? ROLE_HOST : ROLE_MEMBER;
    }

    private int memberCountOf(UUID islandId) {
        return memberCountsOf(List.of(islandId)).getOrDefault(islandId, 0);
    }

    private Map<UUID, Integer> memberCountsOf(Collection<UUID> islandIds) {
        if (islandIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, Integer> counts = new HashMap<>();
        groupMemberRepository.countByGroupIdIn(islandIds).forEach(row ->
                counts.put(row.getGroupId(), (int) row.getMemberCount()));
        return counts;
    }
}
