-- AlterEnum
-- ApplicantStatus drops the test-pipeline values (TEST_SCHEDULED, TEST_COMPLETED,
-- FINAL_APPROVAL). Backfill any rows still on those values to DOCS_REVIEW before
-- recreating the enum, otherwise the USING cast below fails (destructive; dev-safe).
BEGIN;
CREATE TYPE "ApplicantStatus_new" AS ENUM ('PENDING', 'NEEDS_REVIEW', 'DOCS_REVIEW', 'APPROVED', 'REJECTED');
UPDATE "applicants" SET "status" = 'DOCS_REVIEW' WHERE "status" IN ('TEST_SCHEDULED', 'TEST_COMPLETED', 'FINAL_APPROVAL');
ALTER TABLE "public"."applicants" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "applicants" ALTER COLUMN "status" TYPE "ApplicantStatus_new" USING ("status"::text::"ApplicantStatus_new");
ALTER TYPE "ApplicantStatus" RENAME TO "ApplicantStatus_old";
ALTER TYPE "ApplicantStatus_new" RENAME TO "ApplicantStatus";
DROP TYPE "public"."ApplicantStatus_old";
ALTER TABLE "applicants" ALTER COLUMN "status" SET DEFAULT 'PENDING';
COMMIT;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'CUSTOMER';
ALTER TYPE "Role" ADD VALUE 'PARTNER';

-- DropForeignKey
ALTER TABLE "applicant_tests" DROP CONSTRAINT "applicant_tests_applicantId_fkey";

-- AlterTable
ALTER TABLE "applicants" ADD COLUMN     "dob" TIMESTAMP(3),
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "userId" TEXT,
ADD COLUMN     "whatsapp" TEXT;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "partners" ADD COLUMN     "userId" TEXT;

-- AlterTable
-- users.role (single Role) becomes users.roles (Role[]). Add the new column,
-- backfill each existing row's array from its old single role, then drop role.
ALTER TABLE "users" ADD COLUMN     "roles" "Role"[] DEFAULT ARRAY[]::"Role"[];
UPDATE "users" SET "roles" = ARRAY["role"]::"Role"[];
ALTER TABLE "users" DROP COLUMN "role",
ALTER COLUMN "passwordHash" DROP NOT NULL;

-- DropTable
DROP TABLE "applicant_tests";

-- DropTable
DROP TABLE "test_venues";

-- CreateIndex
CREATE UNIQUE INDEX "applicants_userId_key" ON "applicants"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "customers_userId_key" ON "customers"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "partners_userId_key" ON "partners"("userId");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partners" ADD CONSTRAINT "partners_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applicants" ADD CONSTRAINT "applicants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
