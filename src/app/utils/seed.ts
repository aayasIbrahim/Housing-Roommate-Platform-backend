/**
 * Demo seed — idempotent (safe to run repeatedly, only upserts).
 *
 * Creates: 1 admin, 1 owner, 1 seeker (+profile), 2 properties (1 published,
 * 1 draft), 1 favorite, 1 conversation + message, 1 notification.
 *
 * All role emails, passwords, names, and phone numbers come from .env
 * (see src/app/config); seed.ts contains no hardcoded values:
 *   TESTER_ADMIN_*    -> ADMIN role user
 *   TESTER_OWNER_*    -> OWNER role user
 *   TESTER_SEEKER_*   -> SEEKER role user
 * If any required value is missing, the seed process exits with a clear error.
 *
 * Run:  npm run seed        (or: npx prisma db seed)
 */
import bcrypt from "bcrypt";
import config from "../config";
import { prisma } from "../lib/prisma";

const SALT_ROUNDS = Number(config.bcrypt_salt_rounds) || 10;

// All seed credentials come from .env through the config module.
const ADMIN_FIRST_NAME = config.tester_admin_first_name;
const ADMIN_LAST_NAME = config.tester_admin_last_name;
const ADMIN_EMAIL = config.tester_admin_email;
const ADMIN_PASSWORD = config.tester_admin_password;

const OWNER_FIRST_NAME = config.tester_owner_first_name;
const OWNER_LAST_NAME = config.tester_owner_last_name;
const OWNER_EMAIL = config.tester_owner_email;
const OWNER_PASSWORD = config.tester_owner_password;
const OWNER_PHONE = config.tester_owner_phone;

const SEEKER_FIRST_NAME = config.tester_seeker_first_name;
const SEEKER_LAST_NAME = config.tester_seeker_last_name;
const SEEKER_EMAIL = config.tester_seeker_email;
const SEEKER_PASSWORD = config.tester_seeker_password;
const SEEKER_PHONE = config.tester_seeker_phone;

const REQUIRED_SEED_ENV: Record<string, string | undefined> = {
  TESTER_ADMIN_FIRST_NAME: ADMIN_FIRST_NAME,
  TESTER_ADMIN_LAST_NAME: ADMIN_LAST_NAME,
  TESTER_ADMIN_EMAIL: ADMIN_EMAIL,
  TESTER_ADMIN_PASSWORD: ADMIN_PASSWORD,
  TESTER_OWNER_FIRST_NAME: OWNER_FIRST_NAME,
  TESTER_OWNER_LAST_NAME: OWNER_LAST_NAME,
  TESTER_OWNER_EMAIL: OWNER_EMAIL,
  TESTER_OWNER_PASSWORD: OWNER_PASSWORD,
  TESTER_SEEKER_FIRST_NAME: SEEKER_FIRST_NAME,
  TESTER_SEEKER_LAST_NAME: SEEKER_LAST_NAME,
  TESTER_SEEKER_EMAIL: SEEKER_EMAIL,
  TESTER_SEEKER_PASSWORD: SEEKER_PASSWORD,
};

const assertSeedEnv = (): void => {
  const missing = Object.entries(REQUIRED_SEED_ENV)
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `The following .env values are required for seeding: ${missing.join(", ")}. ` +
        "Add them using .env.example as a reference.",
    );
  }
};

// Fixed ids make the property/image upserts below idempotent.
const PUBLISHED_PROPERTY_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_PROPERTY_ID = "22222222-2222-4222-8222-222222222222";
const PROPERTY_IMAGE_ID = "33333333-3333-4333-8333-333333333333";

const main = async (): Promise<void> => {
  assertSeedEnv();

  const [adminHash, ownerHash, seekerHash] = await Promise.all([
    bcrypt.hash(ADMIN_PASSWORD, SALT_ROUNDS),
    bcrypt.hash(OWNER_PASSWORD, SALT_ROUNDS),
    bcrypt.hash(SEEKER_PASSWORD, SALT_ROUNDS),
  ]);

  const admin = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { role: "ADMIN", status: "ACTIVE" },
    create: {
      email: ADMIN_EMAIL,
      password: adminHash,
      firstName: ADMIN_FIRST_NAME,
      lastName: ADMIN_LAST_NAME,
      role: "ADMIN",
      authProvider: "CREDENTIAL",
      emailVerified: true,
      emailVerifiedAt: new Date(),
      status: "ACTIVE",
    },
  });

  const owner = await prisma.user.upsert({
    where: { email: OWNER_EMAIL },
    update: { role: "OWNER", status: "ACTIVE" },
    create: {
      email: OWNER_EMAIL,
      password: ownerHash,
      firstName: OWNER_FIRST_NAME,
      lastName: OWNER_LAST_NAME,
      phone: OWNER_PHONE,
      role: "OWNER",
      authProvider: "CREDENTIAL",
      emailVerified: true,
      emailVerifiedAt: new Date(),
      status: "ACTIVE",
    },
  });

  const seeker = await prisma.user.upsert({
    where: { email: SEEKER_EMAIL },
    update: { role: "SEEKER", status: "ACTIVE" },
    create: {
      email: SEEKER_EMAIL,
      password: seekerHash,
      firstName: SEEKER_FIRST_NAME,
      lastName: SEEKER_LAST_NAME,
      phone: SEEKER_PHONE,
      role: "SEEKER",
      authProvider: "CREDENTIAL",
      emailVerified: true,
      emailVerifiedAt: new Date(),
      status: "ACTIVE",
    },
  });

  await prisma.userProfile.upsert({
    where: { userId: seeker.id },
    update: {},
    create: {
      userId: seeker.id,
      bio: "Student looking for a room near campus.",
      gender: "MALE",
      occupation: "Student",
      university: "University of Dhaka",
      hasPets: false,
      isSmoker: false,
      preferredPropertyType: "SHARED_ROOM",
      preferredCity: "Dhaka",
      budgetMin: "15000",
      budgetMax: "25000",
      moveInDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      languages: ["Bangla", "English"],
    },
  });

  const publishedPropertyData = {
    ownerId: owner.id,
    title: "Sunny 2-bedroom apartment near Dhaka University",
    description:
      "Bright furnished apartment with balcony, 5 minutes walk from campus. Suitable for students and small families.",
    propertyType: "APARTMENT" as const,
    furnishing: "FURNISHED" as const,
    status: "PUBLISHED" as const,
    addressLine: "House 12, Road 5, Azimpur",
    city: "Dhaka",
    region: "Dhaka",
    postalCode: "1205",
    countryCode: "BD",
    bedrooms: 2,
    bathrooms: "2.0",
    maxOccupants: 4,
    rentAmount: "25000",
    currency: "BDT",
    rentalPeriod: "MONTHLY" as const,
    securityDeposit: "25000",
    minimumStay: 6,
    availableFrom: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    houseRules: "No smoking indoors. Guests allowed with prior notice.",
    amenities: ["Wi-Fi", "Parking", "Lift", "Air Conditioning", "Balcony"],
    publishedAt: new Date(),
  };

  const publishedProperty = await prisma.property.upsert({
    where: { id: PUBLISHED_PROPERTY_ID },
    update: publishedPropertyData,
    create: { id: PUBLISHED_PROPERTY_ID, ...publishedPropertyData },
  });

  await prisma.property.upsert({
    where: { id: DRAFT_PROPERTY_ID },
    update: { title: "Cozy studio (draft)" },
    create: {
      id: DRAFT_PROPERTY_ID,
      ownerId: owner.id,
      title: "Cozy studio (draft)",
      description: "Draft listing — not yet submitted for review.",
      propertyType: "STUDIO",
      furnishing: "SEMI_FURNISHED",
      status: "DRAFT",
      addressLine: "House 3, GEC Circle",
      city: "Chattogram",
      countryCode: "BD",
      bedrooms: 1,
      bathrooms: "1.0",
      maxOccupants: 2,
      rentAmount: "15000",
      currency: "BDT",
      rentalPeriod: "MONTHLY",
      amenities: ["Wi-Fi"],
    },
  });

  await prisma.propertyImage.upsert({
    where: { id: PROPERTY_IMAGE_ID },
    update: {},
    create: {
      id: PROPERTY_IMAGE_ID,
      propertyId: publishedProperty.id,
      url: "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688",
      altText: "Living room of the published seed property",
      isPrimary: true,
      sortOrder: 0,
    },
  });

  await prisma.favorite.upsert({
    where: {
      userId_propertyId: {
        userId: seeker.id,
        propertyId: publishedProperty.id,
      },
    },
    update: {},
    create: { userId: seeker.id, propertyId: publishedProperty.id },
  });

  const conversation = await prisma.conversation.upsert({
    where: {
      propertyId_seekerId_ownerId: {
        propertyId: publishedProperty.id,
        seekerId: seeker.id,
        ownerId: owner.id,
      },
    },
    update: {},
    create: {
      propertyId: publishedProperty.id,
      seekerId: seeker.id,
      ownerId: owner.id,
    },
  });

  const existingMessage = await prisma.message.findFirst({
    where: { conversationId: conversation.id },
  });

  if (!existingMessage) {
    await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: seeker.id,
        body: "Hello! Is the apartment near Dhaka University still available?",
      },
    });
  }

  const existingNotification = await prisma.notification.findFirst({
    where: { userId: seeker.id, type: "LISTING" },
  });

  if (!existingNotification) {
    await prisma.notification.create({
      data: {
        userId: seeker.id,
        type: "LISTING",
        title: "Welcome to Housing & Roommate Platform",
        body: "This notification was created by the demo seed.",
        data: { propertyId: publishedProperty.id },
      },
    });
  }

  console.log("Seed completed successfully");
  console.log(`  Admin  : ${admin.email} (role: ${admin.role})`);
  console.log(`  Owner  : ${owner.email} (role: ${owner.role})`);
  console.log(`  Seeker : ${seeker.email} (role: ${seeker.role})`);
  console.log(
    `  Property: ${publishedProperty.title} [${publishedProperty.status}]`,
  );
  console.log(
    "  Passwords come from .env (TESTER_ADMIN_PASSWORD / TESTER_OWNER_PASSWORD / TESTER_SEEKER_PASSWORD)",
  );
};

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
