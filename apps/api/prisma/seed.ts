import path from 'node:path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const prisma = new PrismaClient();

export const DEMO_TEAM_A = 'Mumbai Mavericks';
export const DEMO_TEAM_B = 'Bengaluru Challengers';

export const DEMO_PLAYERS = [
  // Team A — Mumbai Mavericks
  { id: 'mm-1', team: DEMO_TEAM_A, name: 'Rohit Nair', shortName: 'R. Nair', role: 'batter' as const, battingOrder: 1 },
  { id: 'mm-2', team: DEMO_TEAM_A, name: 'Ishan Verma', shortName: 'I. Verma', role: 'keeper' as const, battingOrder: 2 },
  { id: 'mm-3', team: DEMO_TEAM_A, name: 'Surya Iyer', shortName: 'S. Iyer', role: 'batter' as const, battingOrder: 3 },
  { id: 'mm-4', team: DEMO_TEAM_A, name: 'Tilak Rao', shortName: 'T. Rao', role: 'batter' as const, battingOrder: 4 },
  { id: 'mm-5', team: DEMO_TEAM_A, name: 'Hardik Deshmukh', shortName: 'H. Deshmukh', role: 'allrounder' as const, battingOrder: 5 },
  { id: 'mm-6', team: DEMO_TEAM_A, name: 'Naman Joshi', shortName: 'N. Joshi', role: 'allrounder' as const, battingOrder: 6 },
  { id: 'mm-7', team: DEMO_TEAM_A, name: 'Krunal Patil', shortName: 'K. Patil', role: 'allrounder' as const, battingOrder: 7 },
  { id: 'mm-8', team: DEMO_TEAM_A, name: 'Piyush Kulkarni', shortName: 'P. Kulkarni', role: 'bowler' as const, battingOrder: 8 },
  { id: 'mm-9', team: DEMO_TEAM_A, name: 'Jasprit Mehta', shortName: 'J. Mehta', role: 'bowler' as const, battingOrder: 9 },
  { id: 'mm-10', team: DEMO_TEAM_A, name: 'Akash Bhat', shortName: 'A. Bhat', role: 'bowler' as const, battingOrder: 10 },
  { id: 'mm-11', team: DEMO_TEAM_A, name: 'Trent Hayes', shortName: 'T. Hayes', role: 'bowler' as const, battingOrder: 11 },

  // Team B — Bengaluru Challengers
  { id: 'bc-1', team: DEMO_TEAM_B, name: 'Virat Kapoor', shortName: 'V. Kapoor', role: 'batter' as const, battingOrder: 1 },
  { id: 'bc-2', team: DEMO_TEAM_B, name: 'Devdutt Menon', shortName: 'D. Menon', role: 'batter' as const, battingOrder: 2 },
  { id: 'bc-3', team: DEMO_TEAM_B, name: 'Rajat Saxena', shortName: 'R. Saxena', role: 'batter' as const, battingOrder: 3 },
  { id: 'bc-4', team: DEMO_TEAM_B, name: 'Glenn Harper', shortName: 'G. Harper', role: 'allrounder' as const, battingOrder: 4 },
  { id: 'bc-5', team: DEMO_TEAM_B, name: 'Dinesh Reddy', shortName: 'D. Reddy', role: 'keeper' as const, battingOrder: 5 },
  { id: 'bc-6', team: DEMO_TEAM_B, name: 'Shivam Gill', shortName: 'S. Gill', role: 'allrounder' as const, battingOrder: 6 },
  { id: 'bc-7', team: DEMO_TEAM_B, name: 'Washington Das', shortName: 'W. Das', role: 'allrounder' as const, battingOrder: 7 },
  { id: 'bc-8', team: DEMO_TEAM_B, name: 'Mohammed Khan', shortName: 'M. Khan', role: 'bowler' as const, battingOrder: 8 },
  { id: 'bc-9', team: DEMO_TEAM_B, name: 'Yash Choudhary', shortName: 'Y. Choudhary', role: 'bowler' as const, battingOrder: 9 },
  { id: 'bc-10', team: DEMO_TEAM_B, name: 'Harshal Tiwari', shortName: 'H. Tiwari', role: 'bowler' as const, battingOrder: 10 },
  { id: 'bc-11', team: DEMO_TEAM_B, name: 'Josh Turner', shortName: 'J. Turner', role: 'bowler' as const, battingOrder: 11 },
];

export async function runSeed() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMeAdmin!2025';
  const adminName = process.env.ADMIN_NAME || 'Krikbuzz Admin';
  const demoMatchId = process.env.DEMO_MATCH_ID || 'demo';

  const adminHash = await bcrypt.hash(adminPassword, 10);
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: { role: 'admin', name: adminName },
    create: {
      email: adminEmail,
      passwordHash: adminHash,
      name: adminName,
      role: 'admin',
    },
  });

  // Seed one demo fan account for easy manual testing
  const fanHash = await bcrypt.hash('FanPass!2025', 10);
  await prisma.user.upsert({
    where: { email: 'fan@krikbuzz.live' },
    update: {},
    create: {
      email: 'fan@krikbuzz.live',
      passwordHash: fanHash,
      name: 'Aarav Sharma',
      role: 'fan',
    },
  });

  await prisma.match.upsert({
    where: { id: demoMatchId },
    update: {},
    create: {
      id: demoMatchId,
      title: 'Mumbai Mavericks vs Bengaluru Challengers',
      shortTitle: 'MM vs BC',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T20',
      oversLimit: 20,
      teamA: DEMO_TEAM_A,
      teamAShort: 'MM',
      teamB: DEMO_TEAM_B,
      teamBShort: 'BC',
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      firstInningsBattingTeam: DEMO_TEAM_A,
      tossSummary: 'Mumbai Mavericks won the toss and elected to bat first',
      lastSeq: 0,
    },
  });

  for (const p of DEMO_PLAYERS) {
    await prisma.player.upsert({
      where: { id: p.id },
      update: {
        name: p.name,
        shortName: p.shortName,
        role: p.role,
        battingOrder: p.battingOrder,
      },
      create: {
        ...p,
        matchId: demoMatchId,
      },
    });
  }

  console.log(`Seed complete: admin=${adminEmail}, match=${demoMatchId}, players=${DEMO_PLAYERS.length}`);
}

const isMain = process.argv[1]?.includes('seed');
if (isMain) {
  runSeed()
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
