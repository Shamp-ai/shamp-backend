#!/usr/bin/env node
// @ts-nocheck

/*
 * Migration: Ensure every TestSchedule document has an `upcomingNotified` flag.
 *
 *  - Adds the field when missing (default: false).
 *  - Safe to run multiple times – uses $exists filter.
 *
 * Usage:
 *   ts-node backend/src/scripts/migrate-add-upcomingNotified-flag.ts
 */

import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

async function run() {
  const mongoUri =
    process.env.MONGO_URI || process.env.DATABASE_URL || process.env.MONGODB_URI;

  if (!mongoUri) {
    console.error('❌  Missing Mongo connection string in env (MONGO_URI / DATABASE_URL / MONGODB_URI)');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');

  const TestSchedule = (await import('../models/testSchedule.model')).default;

  const res = await TestSchedule.updateMany(
    { upcomingNotified: { $exists: false } },
    { $set: { upcomingNotified: false } },
  );

  console.log(`✅  Added upcomingNotified:false to ${res.modifiedCount} TestSchedule documents`);

  await mongoose.disconnect();
  console.log('Disconnected');
}

if (require.main === module) {
  run().catch((err) => {
    console.error('Migration failed', err);
    process.exit(1);
  });
} 