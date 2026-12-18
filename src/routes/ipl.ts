import { Router } from 'express';
import { asc, desc, eq, ilike, and, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  coaches,
  dataSources,
  matches,
  playerCareerStats,
  playerFranchises,
  playerMatchStats,
  playerSeasonStats,
  players,
  teamSquads,
  teams,
} from '../db/schema.ts';
import { ensureIplSeeded } from '../db/seed-ipl.ts';

const router = Router();

// Middleware ensuring centralized IPL database is initialized lazily
router.use(async (_req, res, next) => {
  try {
    await ensureIplSeeded();
    next();
  } catch (error) {
    console.error('IPL seed/init error:', error);
    res.status(500).json({ error: 'Unable to load centralized IPL database.' });
  }
});

// GET /api/ipl/teams - All 10 IPL franchises
router.get('/teams', async (_req, res) => {
  try {
    const teamRows = await db.select().from(teams).orderBy(asc(teams.name));
    const squadCounts = await db
      .select({
        teamCode: teamSquads.teamCode,
        squadCount: sql<number>`count(*)::int`,
        overseasCount: sql<number>`sum(case when ${players.isOverseas} then 1 else 0 end)::int`,
      })
      .from(teamSquads)
      .innerJoin(players, eq(teamSquads.playerId, players.id))
      .where(eq(teamSquads.season, 2027))
      .groupBy(teamSquads.teamCode);

    const countMap = new Map(squadCounts.map((r) => [r.teamCode, r]));
    const enriched = teamRows.map((t) => ({
      ...t,
      squadCount: countMap.get(t.code)?.squadCount ?? 0,
      overseasCount: countMap.get(t.code)?.overseasCount ?? 0,
    }));

    res.json({ teams: enriched });
  } catch (error) {
    console.error('Error fetching IPL teams:', error);
    res.status(500).json({ error: 'Failed to load IPL teams.' });
  }
});

// GET /api/ipl/teams/:code - Team detail with coaching staff and complete 2027 squad
router.get('/teams/:code', async (req, res) => {
  try {
    const code = req.params.code.toUpperCase().trim();
    const [team] = await db.select().from(teams).where(eq(teams.code, code)).limit(1);
    if (!team) {
      res.status(404).json({ error: 'Franchise not found.' });
      return;
    }

    const staff = await db
      .select()
      .from(coaches)
      .where(eq(coaches.teamCode, code))
      .orderBy(asc(coaches.id));

    const squad = await db
      .select({
        id: players.id,
        slug: players.slug,
        name: players.name,
        country: players.country,
        isOverseas: players.isOverseas,
        role: players.role,
        battingStyle: players.battingStyle,
        bowlingStyle: players.bowlingStyle,
        auctionPrice: teamSquads.auctionPrice,
        squadRole: teamSquads.squadRole,
        isCaptain: teamSquads.isCaptain,
        isViceCaptain: teamSquads.isViceCaptain,
        isWicketkeeper: teamSquads.isWicketkeeper,
        imageUrl: players.imageUrl,
        sourceUrl: teamSquads.sourceUrl,
        verifiedAt: teamSquads.verifiedAt,
      })
      .from(teamSquads)
      .innerJoin(players, eq(teamSquads.playerId, players.id))
      .where(and(eq(teamSquads.teamCode, code), eq(teamSquads.season, 2027)))
      .orderBy(desc(teamSquads.isCaptain), desc(teamSquads.isViceCaptain), asc(players.name));

    res.json({ team, staff, squad });
  } catch (error) {
    console.error('Error fetching team detail:', error);
    res.status(500).json({ error: 'Failed to load team details.' });
  }
});

// GET /api/ipl/players - Searchable & filterable player directory (separates Active 2027 vs Historical/Retired)
router.get('/players', async (req, res) => {
  try {
    const search = (req.query.q as string | undefined)?.trim() ?? '';
    const teamFilter = (req.query.team as string | undefined)?.toUpperCase().trim() ?? '';
    const roleFilter = (req.query.role as string | undefined)?.trim() ?? '';
    const originFilter = (req.query.origin as string | undefined)?.toLowerCase().trim() ?? '';
    const scope = (req.query.scope as string | undefined)?.toLowerCase().trim() ?? 'all';

    const conditions = [];
    if (search) {
      conditions.push(ilike(players.name, `%${search}%`));
    }
    if (roleFilter && roleFilter !== 'all') {
      conditions.push(eq(players.role, roleFilter));
    }
    if (originFilter === 'indian') {
      conditions.push(eq(players.isOverseas, false));
    } else if (originFilter === 'overseas') {
      conditions.push(eq(players.isOverseas, true));
    }

    const baseQuery = db
      .select({
        id: players.id,
        slug: players.slug,
        name: players.name,
        country: players.country,
        isOverseas: players.isOverseas,
        role: players.role,
        battingStyle: players.battingStyle,
        bowlingStyle: players.bowlingStyle,
        teamCode: teamSquads.teamCode,
        auctionPrice: teamSquads.auctionPrice,
        isCaptain: teamSquads.isCaptain,
        isViceCaptain: teamSquads.isViceCaptain,
        isWicketkeeper: teamSquads.isWicketkeeper,
        imageUrl: players.imageUrl,
        bio: players.bio,
        sourceUrl: players.sourceUrl,
        verifiedAt: players.verifiedAt,
      })
      .from(players)
      .leftJoin(
        teamSquads,
        and(eq(teamSquads.playerId, players.id), eq(teamSquads.season, 2027)),
      );

    const allMatched =
      conditions.length > 0
        ? await baseQuery.where(and(...conditions)).orderBy(asc(players.name))
        : await baseQuery.orderBy(asc(players.name));

    let activeCount = 0;
    let retiredCount = 0;
    const withStatus = allMatched.map((r) => {
      const isActive2027 = r.teamCode !== null;
      if (isActive2027) activeCount += 1;
      else retiredCount += 1;
      return { ...r, isActive2027 };
    });

    let rows = withStatus;
    if (scope === 'active') {
      rows = rows.filter((r) => r.isActive2027);
    } else if (scope === 'retired' || scope === 'historical') {
      rows = rows.filter((r) => !r.isActive2027);
    }

    if (teamFilter && teamFilter !== 'ALL') {
      rows = rows.filter((r) => r.teamCode === teamFilter);
    }

    res.json({
      players: rows,
      counts: {
        active: activeCount,
        retired: retiredCount,
        total: withStatus.length,
      },
    });
  } catch (error) {
    console.error('Error fetching players:', error);
    res.status(500).json({ error: 'Failed to load player directory.' });
  }
});

// GET /api/ipl/players/:slug - Complete player profile, career totals, season-wise stats & last 5 matches
router.get('/players/:slug', async (req, res) => {
  try {
    const slugOrId = req.params.slug.trim();
    const isNumericId = /^\d+$/.test(slugOrId);

    const [player] = await db
      .select()
      .from(players)
      .where(isNumericId ? eq(players.id, Number(slugOrId)) : eq(players.slug, slugOrId))
      .limit(1);

    if (!player) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const [squad2027] = await db
      .select()
      .from(teamSquads)
      .where(and(eq(teamSquads.playerId, player.id), eq(teamSquads.season, 2027)))
      .limit(1);

    let currentTeam = null;
    if (squad2027) {
      const [t] = await db
        .select()
        .from(teams)
        .where(eq(teams.code, squad2027.teamCode))
        .limit(1);
      currentTeam = t ?? null;
    }

    const seasonStats = await db
      .select()
      .from(playerSeasonStats)
      .where(eq(playerSeasonStats.playerId, player.id))
      .orderBy(desc(playerSeasonStats.season));

    const recentMatches = await db
      .select()
      .from(playerMatchStats)
      .where(eq(playerMatchStats.playerId, player.id))
      .orderBy(desc(playerMatchStats.matchDate))
      .limit(5);

    const [careerStats] = await db
      .select()
      .from(playerCareerStats)
      .where(eq(playerCareerStats.playerId, player.id))
      .limit(1);

    const franchises = await db
      .select()
      .from(playerFranchises)
      .where(eq(playerFranchises.playerId, player.id))
      .orderBy(asc(playerFranchises.fromYear));

    res.json({
      player,
      isActive2027: Boolean(squad2027),
      squad2027: squad2027 ?? null,
      currentTeam,
      careerStats: careerStats ?? null,
      seasonStats,
      recentMatches,
      franchises,
    });
  } catch (error) {
    console.error('Error fetching player profile:', error);
    res.status(500).json({ error: 'Failed to load player profile.' });
  }
});

// GET /api/ipl/stats - Season & career IPL statistics (2008 to 2027)
router.get('/stats', async (req, res) => {
  try {
    const seasonParam = (req.query.season as string | undefined) ?? 'all';
    const seasonNum = seasonParam === 'all' ? null : Number(seasonParam);

    const rows = await db
      .select({
        playerId: players.id,
        slug: players.slug,
        name: players.name,
        country: players.country,
        isOverseas: players.isOverseas,
        role: players.role,
        season: playerSeasonStats.season,
        teamCode: playerSeasonStats.teamCode,
        matches: playerSeasonStats.matches,
        innings: playerSeasonStats.innings,
        runs: playerSeasonStats.runs,
        highestScore: playerSeasonStats.highestScore,
        battingAvg: playerSeasonStats.battingAvg,
        strikeRate: playerSeasonStats.strikeRate,
        hundreds: playerSeasonStats.hundreds,
        fifties: playerSeasonStats.fifties,
        fours: playerSeasonStats.fours,
        sixes: playerSeasonStats.sixes,
        overs: playerSeasonStats.overs,
        wickets: playerSeasonStats.wickets,
        economy: playerSeasonStats.economy,
        bowlingAvg: playerSeasonStats.bowlingAvg,
        bowlingStrikeRate: playerSeasonStats.bowlingStrikeRate,
        bestBowling: playerSeasonStats.bestBowling,
        fourWickets: playerSeasonStats.fourWickets,
        fiveWickets: playerSeasonStats.fiveWickets,
        catches: playerSeasonStats.catches,
        stumpings: playerSeasonStats.stumpings,
        runOuts: playerSeasonStats.runOuts,
        imageUrl: players.imageUrl,
        sourceUrl: playerSeasonStats.sourceUrl,
        verifiedAt: playerSeasonStats.verifiedAt,
      })
      .from(playerSeasonStats)
      .innerJoin(players, eq(playerSeasonStats.playerId, players.id))
      .where(seasonNum && !Number.isNaN(seasonNum) ? eq(playerSeasonStats.season, seasonNum) : undefined)
      .orderBy(desc(playerSeasonStats.runs), desc(playerSeasonStats.wickets));

    const careerRaw = await db
      .select({
        playerId: players.id,
        slug: players.slug,
        name: players.name,
        country: players.country,
        isOverseas: players.isOverseas,
        role: players.role,
        teamCode2027: teamSquads.teamCode,
        matches: playerCareerStats.matches,
        innings: playerCareerStats.innings,
        runs: playerCareerStats.runs,
        highestScore: playerCareerStats.highestScore,
        battingAvg: playerCareerStats.battingAvg,
        strikeRate: playerCareerStats.strikeRate,
        hundreds: playerCareerStats.hundreds,
        fifties: playerCareerStats.fifties,
        fours: playerCareerStats.fours,
        sixes: playerCareerStats.sixes,
        overs: playerCareerStats.overs,
        wickets: playerCareerStats.wickets,
        economy: playerCareerStats.economy,
        bowlingAvg: playerCareerStats.bowlingAvg,
        bowlingStrikeRate: playerCareerStats.bowlingStrikeRate,
        bestBowling: playerCareerStats.bestBowling,
        fourWickets: playerCareerStats.fourWickets,
        fiveWickets: playerCareerStats.fiveWickets,
        catches: playerCareerStats.catches,
        stumpings: playerCareerStats.stumpings,
        runOuts: playerCareerStats.runOuts,
        imageUrl: players.imageUrl,
        sourceUrl: playerCareerStats.sourceUrl,
        verifiedAt: playerCareerStats.verifiedAt,
      })
      .from(playerCareerStats)
      .innerJoin(players, eq(playerCareerStats.playerId, players.id))
      .leftJoin(
        teamSquads,
        and(eq(teamSquads.playerId, players.id), eq(teamSquads.season, 2027)),
      )
      .orderBy(desc(playerCareerStats.runs), desc(playerCareerStats.wickets));

    const franchiseRows = await db
      .select({
        playerId: playerFranchises.playerId,
        teamCode: playerFranchises.teamCode,
        fromYear: playerFranchises.fromYear,
        toYear: playerFranchises.toYear,
      })
      .from(playerFranchises)
      .orderBy(asc(playerFranchises.fromYear));

    const franchiseHistoryMap = new Map<number, string[]>();
    const lastFranchiseMap = new Map<number, string>();
    for (const f of franchiseRows) {
      const list = franchiseHistoryMap.get(f.playerId) ?? [];
      if (!list.includes(f.teamCode)) list.push(f.teamCode);
      franchiseHistoryMap.set(f.playerId, list);
      lastFranchiseMap.set(f.playerId, f.teamCode);
    }

    const careerRecords = careerRaw.map((c) => {
      const teamsList = franchiseHistoryMap.get(c.playerId) ?? [];
      const primaryTeam = c.teamCode2027 ?? lastFranchiseMap.get(c.playerId) ?? 'IPL';
      return {
        ...c,
        season: 2026,
        teamCode: primaryTeam,
        franchisesLabel: teamsList.length > 0 ? teamsList.join(' · ') : primaryTeam,
      };
    });

    const sources = await db.select().from(dataSources);
    const matchRows = await db
      .select()
      .from(matches)
      .where(seasonNum && !Number.isNaN(seasonNum) ? eq(matches.season, seasonNum) : undefined)
      .orderBy(desc(matches.matchDate));

    res.json({
      season: seasonParam,
      careerRecords,
      records: rows,
      matches: matchRows,
      sources,
    });
  } catch (error) {
    console.error('Error fetching IPL stats:', error);
    res.status(500).json({ error: 'Failed to load IPL statistics.' });
  }
});

export default router;
