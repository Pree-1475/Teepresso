import { neon, NeonQueryFunction } from '@neondatabase/serverless';
import dotenv from 'dotenv';
import { DEFAULT_COMBOS } from '../features/combos/models/comboModel.js';

dotenv.config();

let cachedSql: NeonQueryFunction<false, false> | null = null;
let cachedConnectionString: string | null = null;

function getSqlClient(): NeonQueryFunction<false, false> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL environment variable is required');
  }
  if (!cachedSql || cachedConnectionString !== connectionString) {
    cachedSql = neon(connectionString);
    cachedConnectionString = connectionString;
  }
  return cachedSql;
}

const sqlCallable = ((strings: TemplateStringsArray, ...params: any[]) => {
  return getSqlClient()(strings, ...params);
}) as NeonQueryFunction<false, false>;

sqlCallable.query = ((queryWithPlaceholders: string, params?: any[], queryOpts?: any) => {
  return getSqlClient().query(queryWithPlaceholders, params, queryOpts);
}) as NeonQueryFunction<false, false>['query'];

sqlCallable.unsafe = ((rawSQL: string) => {
  return getSqlClient().unsafe(rawSQL);
}) as NeonQueryFunction<false, false>['unsafe'];

sqlCallable.transaction = ((queriesOrFn: any, opts?: any) => {
  return getSqlClient().transaction(queriesOrFn, opts);
}) as NeonQueryFunction<false, false>['transaction'];

export const sql: NeonQueryFunction<false, false> = sqlCallable;

let initPromise: Promise<void> | null = null;

const runInitNeonDatabase = async (): Promise<void> => {
  if (!process.env.DATABASE_URL?.trim()) {
    console.warn('⚠️ DATABASE_URL is not configured; skipping database schema initialization.');
    return;
  }

  console.log('🚀 Initializing Neon PostgreSQL Database Schema...');

  // 1. Users Table
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      phone VARCHAR(50),
      password VARCHAR(255),
      "orgName" VARCHAR(255),
      "orgType" VARCHAR(100),
      "totalOrders" INT DEFAULT 0,
      "totalSpent" INT DEFAULT 0,
      "lastOrderDate" VARCHAR(100),
      role VARCHAR(50) DEFAULT 'customer',
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS password VARCHAR(255);`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS "orgName" VARCHAR(255);`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS "orgType" VARCHAR(100);`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS "totalOrders" INT DEFAULT 0;`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS "totalSpent" INT DEFAULT 0;`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS "lastOrderDate" VARCHAR(100);`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(50) DEFAULT 'customer';`;

  // 2. Products Table
  await sql`
    CREATE TABLE IF NOT EXISTS products (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL,
      "shortDesc" TEXT,
      "startingPrice" INT NOT NULL,
      "priceRange" VARCHAR(100),
      colors JSONB,
      sizes JSONB,
      patterns JSONB,
      image TEXT,
      gallery JSONB,
      "popularFor" TEXT,
      "requiresSizes" BOOLEAN DEFAULT true,
      "requiresColors" BOOLEAN DEFAULT true,
      "requiresPatterns" BOOLEAN DEFAULT false,
      "requiresMockup" BOOLEAN DEFAULT true,
      "applyVolumeDiscount" BOOLEAN DEFAULT false,
      "isSeasonalKurta" BOOLEAN DEFAULT false,
      tiers JSONB,
      stock INT,
      "sizesStock" JSONB,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE products ADD COLUMN IF NOT EXISTS gallery JSONB;`;

  // 3. Orders Table
  await sql`
    CREATE TABLE IF NOT EXISTS orders (
      id VARCHAR(100) PRIMARY KEY,
      "orderId" VARCHAR(100) UNIQUE NOT NULL,
      "customerName" VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      phone VARCHAR(50),
      "orgName" VARCHAR(255),
      "orgType" VARCHAR(100),
      "productName" TEXT NOT NULL,
      category VARCHAR(100) NOT NULL,
      "totalPieces" INT NOT NULL,
      "totalAmount" INT NOT NULL,
      "orderDate" VARCHAR(100) NOT NULL,
      "estimatedDelivery" VARCHAR(100),
      "currentStage" VARCHAR(100) DEFAULT 'Received',
      "isUrgent" BOOLEAN DEFAULT false,
      "paymentStatus" VARCHAR(50) DEFAULT 'Pending',
      "paymentDetails" JSONB,
      "razorpayOrderId" VARCHAR(100),
      "userId" VARCHAR(100),
      "mockupUrl" TEXT,
      "mockupStatus" VARCHAR(100),
      "revisionNote" TEXT,
      "softCopyUrl" TEXT,
      "hasWatermark" BOOLEAN DEFAULT true,
      "whatsappNotificationSent" BOOLEAN DEFAULT false,
      "dispatchDetails" JSONB,
      "deliveryAddress" TEXT,
      "approvalToken" VARCHAR(128),
      notes TEXT,
      items JSONB,
      "voiceNoteUrl" TEXT,
      "voiceNoteDuration" INT,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "voiceNoteUrl" TEXT;`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "voiceNoteDuration" INT;`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "deliveryAddress" TEXT;`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "revisionNote" TEXT;`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "approvalToken" VARCHAR(128);`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "orgName" VARCHAR(255);`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "orgType" VARCHAR(100);`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "razorpayOrderId" VARCHAR(100);`;
  await sql`CREATE INDEX IF NOT EXISTS idx_orders_razorpay_order_id ON orders ("razorpayOrderId");`;
  await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS "userId" VARCHAR(100);`;
  await sql`CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders ("userId");`;

  // 4. Inventory Table
  await sql`
    CREATE TABLE IF NOT EXISTS inventory (
      id VARCHAR(100) PRIMARY KEY,
      "itemCode" VARCHAR(100) UNIQUE NOT NULL,
      "itemName" VARCHAR(255) NOT NULL,
      category VARCHAR(100) NOT NULL,
      "stockLevel" INT NOT NULL,
      "reorderPoint" INT NOT NULL,
      "unitPrice" INT NOT NULL,
      unit VARCHAR(50) NOT NULL,
      "lastRestocked" VARCHAR(100) NOT NULL,
      supplier VARCHAR(255),
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  // 5. Attendance Table
  await sql`
    CREATE TABLE IF NOT EXISTS attendance (
      id VARCHAR(100) PRIMARY KEY,
      "staffName" VARCHAR(255) NOT NULL,
      role VARCHAR(100) NOT NULL,
      date VARCHAR(100) NOT NULL,
      status VARCHAR(50) NOT NULL,
      "checkIn" VARCHAR(50),
      "checkOut" VARCHAR(50),
      notes TEXT,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  // 6. Categories Table
  await sql`
    CREATE TABLE IF NOT EXISTS categories (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(100) UNIQUE NOT NULL,
      slug VARCHAR(100) UNIQUE NOT NULL,
      image TEXT,
      description TEXT,
      "displayOrder" INT DEFAULT 0,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE categories ADD COLUMN IF NOT EXISTS "displayOrder" INT DEFAULT 0;`;

  // 7. Colors Table
  await sql`
    CREATE TABLE IF NOT EXISTS colors (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      hex VARCHAR(50) UNIQUE NOT NULL,
      "displayOrder" INT DEFAULT 0,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE colors ADD COLUMN IF NOT EXISTS "displayOrder" INT DEFAULT 0;`;

  // 8. Sizes Table
  await sql`
    CREATE TABLE IF NOT EXISTS sizes (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(50) NOT NULL,
      category VARCHAR(100) NOT NULL,
      chest VARCHAR(50),
      length VARCHAR(50),
      "displayOrder" INT DEFAULT 0,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE sizes ADD COLUMN IF NOT EXISTS "displayOrder" INT DEFAULT 0;`;

  // 9. Patterns Table
  await sql`
    CREATE TABLE IF NOT EXISTS patterns (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(100) UNIQUE NOT NULL,
      image TEXT,
      "displayOrder" INT DEFAULT 0,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE patterns ADD COLUMN IF NOT EXISTS "displayOrder" INT DEFAULT 0;`;

  // 10. Settings Table
  await sql`
    CREATE TABLE IF NOT EXISTS settings (
      id VARCHAR(100) PRIMARY KEY,
      key VARCHAR(100) UNIQUE NOT NULL,
      value JSONB NOT NULL,
      "createdAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  // 11. Combos Table
  await sql`
    CREATE TABLE IF NOT EXISTS combos (
      id VARCHAR(100) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      subtitle VARCHAR(255),
      description TEXT,
      "isPopular" BOOLEAN DEFAULT false,
      "isActive" BOOLEAN DEFAULT true,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      "originalPrice" INT NOT NULL DEFAULT 0,
      "comboPrice" INT NOT NULL DEFAULT 0,
      savings INT NOT NULL DEFAULT 0,
      "sizePricing" JSONB DEFAULT '{}'::jsonb,
      "displayOrder" INT DEFAULT 0,
      "createdAt" TIMESTAMP DEFAULT NOW(),
      "updatedAt" TIMESTAMP DEFAULT NOW()
    );
  `;

  // Seed default combos only once (gated by settings.combosSeeded)
  const seededRows = await sql`SELECT value FROM settings WHERE key = 'combosSeeded' LIMIT 1`;
  const alreadySeeded =
    seededRows.length > 0 &&
    (seededRows[0].value === true || seededRows[0].value === 'true');

  if (!alreadySeeded) {
    const existing = await sql`SELECT count(*) FROM combos`;
    const count = Number(existing[0]?.count || 0);
    if (count === 0) {
      console.log('🌱 Seeding initial 3 dynamic combos into database...');
      for (const c of DEFAULT_COMBOS) {
        await sql`
          INSERT INTO combos (
            id, name, subtitle, description, "isPopular", "isActive",
            "displayOrder", "originalPrice", "comboPrice", savings, items, "sizePricing"
          ) VALUES (
            ${c.id}, ${c.name}, ${c.subtitle}, ${c.description}, ${c.isPopular}, ${c.isActive},
            ${c.displayOrder}, ${c.originalPrice}, ${c.comboPrice}, ${c.savings},
            ${JSON.stringify(c.items)}::jsonb, ${JSON.stringify(c.sizePricing)}::jsonb
          ) ON CONFLICT (id) DO NOTHING
        `;
      }
    }

    await sql`
      INSERT INTO settings (id, key, value)
      VALUES ('set_combosSeeded', 'combosSeeded', 'true'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
    `;
  }

  console.log('✅ Neon PostgreSQL Database Schema Verified Cleanly!');
};

// Initialize Neon PostgreSQL Database Schema Tables (shared single promise)
export const initNeonDatabase = (): Promise<void> => {
  if (!initPromise) {
    initPromise = runInitNeonDatabase().catch((error) => {
      console.error('❌ Error initializing Neon PostgreSQL tables:', error);
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
};

// Safely await DB initialization in request middleware without crashing server startup
export const ensureDbInitialized = async (): Promise<void> => {
  try {
    await initNeonDatabase();
  } catch {
    // Error already logged in initNeonDatabase; downstream handlers return proper HTTP errors or dev fallback
  }
};
