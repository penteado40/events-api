-- Who is in each Team (PROJ-183). Both foreign keys carry groupId, so a Team and a
-- person of different Groups never mix, and deleting a group_members row (any way out
-- of the Group) takes the person out of the Teams of that Group in the same statement.
-- Only adds: no existing row changes, and the API of before it keeps working.
-- CreateTable
CREATE TABLE "team_members" (
    "id" SERIAL NOT NULL,
    "teamId" INTEGER NOT NULL,
    "groupId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" INTEGER,
    "updatedById" INTEGER,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "team_members_groupId_userId_idx" ON "team_members"("groupId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_teamId_userId_key" ON "team_members"("teamId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_id_groupId_key" ON "teams"("id", "groupId");

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_teamId_groupId_fkey" FOREIGN KEY ("teamId", "groupId") REFERENCES "teams"("id", "groupId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_groupId_userId_fkey" FOREIGN KEY ("groupId", "userId") REFERENCES "group_members"("groupId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

