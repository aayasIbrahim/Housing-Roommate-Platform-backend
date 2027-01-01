/**
 * Idempotent demo seed.
 *
 * Creates exactly 20 records for every model in the Prisma schema.
 * Run with: npm run seed
 */
import bcrypt from "bcrypt";
import config from "../config";
import { prisma } from "../lib/prisma";

const SALT_ROUNDS = Number(config.bcrypt_salt_rounds) || 10;
const SEED_PASSWORD = config.tester_seeker_password || "SeedPassword123!";

const fixedUuid = (segment: number, index: number): string => {
  const first = segment.toString(16).padStart(8, "0");
  const tail = (index + 1).toString().padStart(12, "0");
  return `${first}-0000-4000-8000-${tail}`;
};

const main = async (): Promise<void> => {
  if (!SEED_PASSWORD) {
    throw new Error("TESTER_SEEKER_PASSWORD is required for seeding");
  }

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, SALT_ROUNDS);
  const now = new Date();

  const users: Array<{ id: string; email: string; role: "ADMIN" | "OWNER" | "SEEKER" }> = [];

  for (let i = 0; i < 20; i += 1) {
    const id = fixedUuid(0x10000001, i);
    let email = `seeker-${String(i + 1).padStart(2, "0")}@seed.local`;
    let role: "ADMIN" | "OWNER" | "SEEKER" = i === 0 ? "ADMIN" : i <= 10 ? "OWNER" : "SEEKER";

    if (i === 0 && config.tester_admin_email) {
      email = config.tester_admin_email;
    } else if (i === 1 && config.tester_owner_email) {
      email = config.tester_owner_email;
    } else if (i === 2 && config.tester_seeker_email) {
      email = config.tester_seeker_email;
    }

    if (i === 0) role = "ADMIN";
    if (i === 1) role = "OWNER";
    if (i === 2) role = "SEEKER";

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        role,
        status: "ACTIVE",
        emailVerified: true,
        emailVerifiedAt: now,
      },
      create: {
        id,
        email,
        password: passwordHash,
        firstName: i === 0 && config.tester_admin_first_name ? config.tester_admin_first_name : `User${i + 1}`,
        lastName: i === 0 && config.tester_admin_last_name ? config.tester_admin_last_name : "Seed",
        phone: `0171000${String(i + 1).padStart(4, "0")}`,
        role,
        authProvider: "CREDENTIAL",
        emailVerified: true,
        emailVerifiedAt: now,
        status: "ACTIVE",
      },
    });

    users.push({ id: user.id, email: user.email, role: user.role });
  }

  const admin = users[0];
  const owners = users.filter((user) => user.role === "OWNER");
  const seekers = users.filter((user) => user.role === "SEEKER");

  // 20 user profiles
  for (let i = 0; i < 20; i += 1) {
    await prisma.userProfile.upsert({
      where: { userId: users[i].id },
      update: {
        bio: `Demo profile ${i + 1}`,
        gender: i % 2 === 0 ? "MALE" : "FEMALE",
        occupation: i % 3 === 0 ? "Student" : "Professional",
        preferredCity: i % 2 === 0 ? "Dhaka" : "Chattogram",
        budgetMin: String(10000 + i * 1000),
        budgetMax: String(20000 + i * 1500),
      },
      create: {
        id: fixedUuid(0x20000001, i),
        userId: users[i].id,
        bio: `Demo profile ${i + 1}`,
        gender: i % 2 === 0 ? "MALE" : "FEMALE",
        occupation: i % 3 === 0 ? "Student" : "Professional",
        university: i % 3 === 0 ? "University of Dhaka" : null,
        hasPets: i % 4 === 0,
        isSmoker: i % 5 === 0,
        preferredPropertyType: i % 2 === 0 ? "APARTMENT" : "SHARED_ROOM",
        preferredCity: i % 2 === 0 ? "Dhaka" : "Chattogram",
        budgetMin: String(10000 + i * 1000),
        budgetMax: String(20000 + i * 1500),
        moveInDate: new Date(now.getTime() + (i + 1) * 86400000),
        languages: i % 2 === 0 ? ["Bangla", "English"] : ["Bangla"],
      },
    });
  }

  // 20 properties
  const properties: string[] = [];
  const propertyTypes = ["APARTMENT", "HOUSE", "ROOM", "STUDIO", "SHARED_ROOM", "OTHER"] as const;
  const furnishingTypes = ["FURNISHED", "SEMI_FURNISHED", "UNFURNISHED"] as const;

  for (let i = 0; i < 20; i += 1) {
    const id = fixedUuid(0x30000001, i);
    const owner = owners[i % owners.length];
    const city = i % 2 === 0 ? "Dhaka" : "Chattogram";
    const data = {
      ownerId: owner.id,
      title: `Seed Property ${i + 1}`,
      description: `Comfortable demo listing number ${i + 1}, located in ${city}.`,
      propertyType: propertyTypes[i % propertyTypes.length],
      furnishing: furnishingTypes[i % furnishingTypes.length],
      status: i % 5 === 0 ? ("PENDING_REVIEW" as const) : ("PUBLISHED" as const),
      addressLine: `House ${i + 1}, Seed Road`,
      city,
      region: i % 2 === 0 ? "Dhaka" : "Chattogram",
      postalCode: String(1000 + i),
      countryCode: "BD",
      bedrooms: 1 + (i % 4),
      bathrooms: String(1 + (i % 3) * 0.5),
      maxOccupants: 1 + (i % 5),
      rentAmount: String(12000 + i * 1000),
      currency: "BDT",
      rentalPeriod: "MONTHLY" as const,
      securityDeposit: String(12000 + i * 1000),
      minimumStay: 1 + (i % 12),
      availableFrom: new Date(now.getTime() + i * 86400000),
      houseRules: "No smoking. Quiet hours after 10 PM.",
      amenities: ["Wi-Fi", "Water", "Parking"],
      viewsCount: i * 7,
      publishedAt: i % 5 === 0 ? null : now,
    };

    await prisma.property.upsert({
      where: { id },
      update: data,
      create: { id, ...data },
    });
    properties.push(id);
  }

  // 20 property images
  const propertyImageUrls = [
    "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688",
    "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2",
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267",
    "https://images.unsplash.com/photo-1493663284031-b7e3aefcae8e",
    "https://images.unsplash.com/photo-1564013799919-ab600027ffc6",
    "https://images.unsplash.com/photo-1600585154340-be6161a56a0c",
    "https://images.unsplash.com/photo-1600607687939-ce8a6c25118c",
    "https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea",
    "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0",
    "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d",
    "https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3",
    "https://images.unsplash.com/photo-1600607688969-a5bfcd646154",
    "https://images.unsplash.com/photo-1600585154526-990dced4db0d",
    "https://images.unsplash.com/photo-1600573472550-8090b5e0745e",
    "https://images.unsplash.com/photo-1600607688066-890987f18a86",
    "https://images.unsplash.com/photo-1600566752355-35792bedcfea",
    "https://images.unsplash.com/photo-1600607688960-e095ff83135c",
    "https://images.unsplash.com/photo-1600585152915-d208bec867a1",
    "https://images.unsplash.com/photo-1600566753051-f0b89df2dd90",
    "https://images.unsplash.com/photo-1600607687644-c7171b42498f",
  ];

  for (let i = 0; i < 20; i += 1) {
    await prisma.propertyImage.upsert({
      where: { id: fixedUuid(0x40000001, i) },
      update: { url: propertyImageUrls[i] },
      create: {
        id: fixedUuid(0x40000001, i),
        propertyId: properties[i],
        url: propertyImageUrls[i],
        altText: `Property ${i + 1} image`,
        isPrimary: i % 2 === 0,
        sortOrder: i % 2,
      },
    });
  }

  // 20 owner applications
  const applications: string[] = [];
  for (let i = 0; i < 20; i += 1) {
    const id = fixedUuid(0x50000001, i);
    await prisma.ownerApplication.upsert({
      where: { id },
      update: {
        status: i % 3 === 0 ? "APPROVED" : i % 3 === 1 ? "PENDING" : "REJECTED",
        reviewedById: i % 3 !== 1 ? admin.id : null,
      },
      create: {
        id,
        applicantId: users[i].id,
        status: i % 3 === 0 ? "APPROVED" : i % 3 === 1 ? "PENDING" : "REJECTED",
        businessName: `Seed Homes ${i + 1}`,
        message: `Owner application ${i + 1}`,
        emailVerified: true,
        verifiedAt: now,
        reviewedById: i % 3 !== 1 ? admin.id : null,
        reviewedAt: i % 3 !== 1 ? now : null,
        rejectionReason: i % 3 === 2 ? "Incomplete business documentation" : null,
      },
    });
    applications.push(id);
  }

  // 20 owner application documents
  const documentTypes = ["GOVERNMENT_ID", "PROOF_OF_OWNERSHIP", "AUTHORIZATION_LETTER", "OTHER"] as const;
  for (let i = 0; i < 20; i += 1) {
    await prisma.ownerApplicationDocument.upsert({
      where: { id: fixedUuid(0x60000001, i) },
      update: { fileUrl: `https://example.com/seed/document-${i + 1}.pdf` },
      create: {
        id: fixedUuid(0x60000001, i),
        applicationId: applications[i],
        uploadedById: users[i].id,
        type: documentTypes[i % documentTypes.length],
        fileUrl: `https://example.com/seed/document-${i + 1}.pdf`,
      },
    });
  }

  // 20 bookings
  const bookings: string[] = [];
  const bookingStatuses = ["PENDING", "APPROVED", "REJECTED", "CANCELLED", "COMPLETED"] as const;
  for (let i = 0; i < 20; i += 1) {
    const id = fixedUuid(0x70000001, i);
    const seeker = seekers[i % seekers.length];
    const propertyId = properties[i];
    const propertyOwner = owners[i % owners.length];
    await prisma.booking.upsert({
      where: { id },
      update: {
        status: bookingStatuses[i % bookingStatuses.length],
        moveInDate: new Date(now.getTime() + (i + 7) * 86400000),
      },
      create: {
        id,
        propertyId,
        seekerId: seeker.id,
        ownerId: propertyOwner.id,
        status: bookingStatuses[i % bookingStatuses.length],
        moveInDate: new Date(now.getTime() + (i + 7) * 86400000),
        occupants: 1 + (i % 3),
        message: `Booking message ${i + 1}`,
        rentAmount: String(12000 + i * 1000),
        securityDeposit: String(12000 + i * 1000),
        currency: "BDT",
      },
    });
    bookings.push(id);
  }

  // 20 favorites
  for (let i = 0; i < 20; i += 1) {
    await prisma.favorite.upsert({
      where: {
        userId_propertyId: {
          userId: seekers[i % seekers.length].id,
          propertyId: properties[i],
        },
      },
      update: {},
      create: {
        id: fixedUuid(0x80000001, i),
        userId: seekers[i % seekers.length].id,
        propertyId: properties[i],
      },
    });
  }

  // 20 reviews
  for (let i = 0; i < 20; i += 1) {
    await prisma.review.upsert({
      where: { bookingId: bookings[i] },
      update: { status: i % 4 === 0 ? "HIDDEN" : "PUBLISHED", rating: 3 + (i % 3) },
      create: {
        id: fixedUuid(0x90000001, i),
        bookingId: bookings[i],
        propertyId: properties[i],
        authorId: seekers[i % seekers.length].id,
        rating: 3 + (i % 3),
        comment: `This seed property is comfortable and well located. Review ${i + 1}.`,
        status: i % 4 === 0 ? "HIDDEN" : "PUBLISHED",
      },
    });
  }

  // 20 conversations
  const conversations: string[] = [];
  for (let i = 0; i < 20; i += 1) {
    const seeker = seekers[i % seekers.length];
    const owner = owners[i % owners.length];
    const conversation = await prisma.conversation.upsert({
      where: {
        propertyId_seekerId_ownerId: {
          propertyId: properties[i],
          seekerId: seeker.id,
          ownerId: owner.id,
        },
      },
      update: {},
      create: {
        id: fixedUuid(0xa0000001, i),
        propertyId: properties[i],
        seekerId: seeker.id,
        ownerId: owner.id,
        bookingId: i % 2 === 0 ? bookings[i] : null,
      },
    });
    conversations.push(conversation.id);
  }

  // 20 messages
  for (let i = 0; i < 20; i += 1) {
    await prisma.message.upsert({
      where: { id: fixedUuid(0xb0000001, i) },
      update: { body: `Seed message ${i + 1}: is this property still available?` },
      create: {
        id: fixedUuid(0xb0000001, i),
        conversationId: conversations[i],
        senderId: i % 2 === 0 ? seekers[i % seekers.length].id : owners[i % owners.length].id,
        body: `Seed message ${i + 1}: is this property still available?`,
        clientMessageId: fixedUuid(0xc0000001, i),
      },
    });
  }

  // 20 reports
  for (let i = 0; i < 20; i += 1) {
    await prisma.report.upsert({
      where: { id: fixedUuid(0xd0000001, i) },
      update: { status: i % 3 === 0 ? "RESOLVED" : "OPEN" },
      create: {
        id: fixedUuid(0xd0000001, i),
        reporterId: seekers[i % seekers.length].id,
        reportedUserId: i % 2 === 0 ? owners[i % owners.length].id : null,
        propertyId: i % 2 === 0 ? properties[i] : null,
        bookingId: i % 2 === 1 ? bookings[i] : null,
        assigneeId: i % 4 === 0 ? admin.id : null,
        reason: i % 2 === 0 ? "Misleading listing" : "Inappropriate behavior",
        details: `Demo report details ${i + 1}`,
        status: i % 3 === 0 ? "RESOLVED" : "OPEN",
        resolution: i % 3 === 0 ? "Issue reviewed and resolved" : null,
        resolvedAt: i % 3 === 0 ? now : null,
      },
    });
  }

  // 20 notifications
  const notificationTypes = ["SYSTEM", "LISTING", "BOOKING", "PAYMENT", "MESSAGE", "REVIEW", "OWNER_APPLICATION", "REFUND"] as const;
  for (let i = 0; i < 20; i += 1) {
    await prisma.notification.upsert({
      where: { id: fixedUuid(0xe0000001, i) },
      update: { readAt: i % 4 === 0 ? now : null },
      create: {
        id: fixedUuid(0xe0000001, i),
        userId: users[i].id,
        type: notificationTypes[i % notificationTypes.length],
        title: `Seed Notification ${i + 1}`,
        body: `This is demo notification ${i + 1}.`,
        data: { seedIndex: i + 1 },
        readAt: i % 4 === 0 ? now : null,
      },
    });
  }

  // 20 payments
  const payments: string[] = [];
  for (let i = 0; i < 20; i += 1) {
    const id = fixedUuid(0xf0000001, i);
    const seeker = seekers[i % seekers.length];
    const owner = owners[i % owners.length];
    const status = i % 5 === 0 ? "SUCCEEDED" : i % 5 === 1 ? "FAILED" : "PENDING";
    await prisma.payment.upsert({
      where: { id },
      update: { status, paidAt: status === "SUCCEEDED" ? now : null },
      create: {
        id,
        bookingId: i % 2 === 0 ? bookings[i] : null,
        payerId: seeker.id,
        ownerId: owner.id,
        provider: "STRIPE",
        purpose: i % 4 === 0 ? "SECURITY_DEPOSIT" : i % 4 === 1 ? "RENT" : i % 4 === 2 ? "BOOKING" : "PLATFORM_FEE",
        status,
        amount: String(12000 + i * 500),
        platformFee: String(500 + i * 10),
        currency: "BDT",
        idempotencyKey: `seed-payment-${i + 1}`,
        paidAt: status === "SUCCEEDED" ? now : null,
      },
    });
    payments.push(id);
  }

  // 20 refunds
  for (let i = 0; i < 20; i += 1) {
    await prisma.refund.upsert({
      where: { id: fixedUuid(0xf1000001, i) },
      update: { status: i % 3 === 0 ? "SUCCEEDED" : "PENDING" },
      create: {
        id: fixedUuid(0xf1000001, i),
        paymentId: payments[i],
        status: i % 3 === 0 ? "SUCCEEDED" : "PENDING",
        amount: String(1000 + i * 100),
        reason: "Demo refund",
        processedAt: i % 3 === 0 ? now : null,
      },
    });
  }

  // 20 Stripe webhook events
  for (let i = 0; i < 20; i += 1) {
    const id = `evt_seed_${String(i + 1).padStart(2, "0")}`;
    await prisma.stripeWebhookEvent.upsert({
      where: { id },
      update: { processedAt: i % 3 === 0 ? now : null, attempts: i % 4 },
      create: {
        id,
        eventType: i % 2 === 0 ? "payment_intent.succeeded" : "charge.refunded",
        payload: { seed: true, index: i + 1 },
        processedAt: i % 3 === 0 ? now : null,
        attempts: i % 4,
      },
    });
  }

  // 20 admin audit logs
  const auditTypes = ["USER", "PROPERTY", "BOOKING", "PAYMENT", "REFUND", "REVIEW", "REPORT", "OWNER_APPLICATION"] as const;
  for (let i = 0; i < 20; i += 1) {
    await prisma.adminAuditLog.upsert({
      where: { id: fixedUuid(0xf2000001, i) },
      update: { details: { seed: true, index: i + 1 } },
      create: {
        id: fixedUuid(0xf2000001, i),
        actorId: admin.id,
        action: `SEED_${auditTypes[i % auditTypes.length]}_${i + 1}`,
        targetType: auditTypes[i % auditTypes.length],
        targetId: String(i + 1),
        details: { seed: true, index: i + 1 },
        ipAddress: `127.0.0.${i + 1}`,
      },
    });
  }

  console.log("Seed completed: 20 records for every Prisma model.");
  console.log(`Users: ${users.length}, Properties: ${properties.length}, Bookings: ${bookings.length}`);
};

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
