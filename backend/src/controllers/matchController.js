import User from "../models/User.js";
import WorkoutSchedule from "../models/WorkoutSchedule.js";
import Block from "../models/Block.js";
import Connection from "../models/Connection.js";
import { calculateMatchScore } from "../utils/matchCalculator.js";
import { buildGymRegex } from "../utils/gymUtils.js";
import {
    generateTimeReason,
    generateCommonDaysReason,
    generateWorkoutReason,
} from "../utils/matchReasons.js";

const hasCompleteWorkout = (schedule = []) =>
  schedule.some(
    (workout) =>
      workout.day &&
      workout.startTime &&
      workout.endTime &&
      Array.isArray(workout.muscleGroups) &&
      workout.muscleGroups.length > 0
  );

const formatCandidateMatch = ({
  candidate,
  schedule,
  currentUserSchedule,
  hasOtherConnection,
}) => {
  const matchData = calculateMatchScore(currentUserSchedule, schedule);

  const scheduleToReturn = candidate.showWorkoutTime
    ? schedule
    : schedule.map((workout) => ({
        day: workout.day,
        muscleGroups: workout.muscleGroups,
      }));

  const candidateHasSchedule = hasCompleteWorkout(schedule);
  const currentUserHasSchedule = hasCompleteWorkout(currentUserSchedule);

  let matchReasons;
  if (!currentUserHasSchedule) {
    matchReasons = [
      "Add your weekly workout schedule to calculate compatibility.",
      "You can still connect with members at your gym.",
    ];
  } else if (!candidateHasSchedule) {
    matchReasons = [
      "This gym member hasn't added a weekly workout schedule yet.",
    ];
  } else {
    matchReasons = [
      generateTimeReason(matchData.overlapMinutes),
      generateCommonDaysReason(matchData.commonDays),
      generateWorkoutReason(matchData.commonWorkoutGroups),
    ];
  }

  const candidateToReturn = candidate.toObject();
  delete candidateToReturn.password;
  delete candidateToReturn.showWorkoutTime;
  delete candidateToReturn.isMatchAvailable;
  delete candidateToReturn.partnerRequestPermission;

  return {
    candidate: candidateToReturn,
    schedule: scheduleToReturn,
    matchScore: matchData.matchScore,
    matchPercentage: `${(matchData.matchScore * 100).toFixed(2)}%`,
    scoreBreakdown: {
      timeScore: `${(matchData.timeScore * 100).toFixed(2)}%`,
      dayScore: `${(matchData.dayScore * 100).toFixed(2)}%`,
      workoutScore: `${(matchData.workoutScore * 100).toFixed(2)}%`,
    },
    matchReasons,
    hasSchedule: candidateHasSchedule,
    hasOtherConnection,
    isMatchAvailable: candidate.isMatchAvailable !== false,
    partnerRequestPermission: candidate.partnerRequestPermission || "everyone",
  };
};

export const getEligibleCandidates = async (req, res, next) => {
  try {
    const currentUser = await User.findById(req.userId).select("gymId");
    const gymRegex = buildGymRegex(currentUser?.gymId);

    if (!gymRegex) {
      return res.status(200).json({
        success: true,
        gymMissing: true,
        eligibleCandidates: [],
        allGymCandidates: [],
      });
    }

    const currentUserSchedule = await WorkoutSchedule.find({
      userId: req.userId,
    });

    const [blockedUsers, blockedByUsers, allConnections] = await Promise.all([
      Block.find({ blockerId: req.userId }),
      Block.find({ blockedId: req.userId }),
      Connection.find({}),
    ]);

    const blockedUserIds = blockedUsers.map((block) => block.blockedId);
    const blockedByUserIds = blockedByUsers.map((block) => block.blockerId);

    const connectedUserIds = new Set();

    allConnections.forEach((conn) => {
      connectedUserIds.add(conn.user1.toString());
      connectedUserIds.add(conn.user2.toString());
    });

    if (connectedUserIds.has(req.userId.toString())) {
      return res.status(200).json({
        success: true,
        alreadyConnected: true,
        eligibleCandidates: [],
        allGymCandidates: [],
      });
    }

    const sameGymUsers = await User.find({
      gymId: { $regex: gymRegex },
      _id: {
        $ne: req.userId,
        $nin: [
          ...blockedUserIds,
          ...blockedByUserIds,
          ...Array.from(connectedUserIds),
        ],
      },
    }).select("-password");

    const candidatesWithSchedules = await Promise.all(
      sameGymUsers.map(async (candidate) => {
        const schedule = await WorkoutSchedule.find({
          userId: candidate._id,
        });
        return { candidate, schedule };
      })
    );

    const currentUserHasSchedule = hasCompleteWorkout(currentUserSchedule);
    const allGymCandidates = [];
    const matchedCandidates = [];

    for (const item of candidatesWithSchedules) {
      if (item.candidate.profileVisibility === "connections") {
        continue;
      }

      const formatted = formatCandidateMatch({
        candidate: item.candidate,
        schedule: item.schedule,
        currentUserSchedule,
        hasOtherConnection: false,
      });

      allGymCandidates.push(formatted);

      const isEligibleForRecommended =
        item.candidate.isAvailable !== false &&
        item.candidate.isMatchAvailable !== false &&
        currentUserHasSchedule &&
        formatted.hasSchedule &&
        formatted.matchScore >= 0.60;

      if (isEligibleForRecommended) {
        matchedCandidates.push({ ...formatted });
      }
    }

    const sortByScoreThenName = (a, b) => {
      if (b.matchScore !== a.matchScore) {
        return b.matchScore - a.matchScore;
      }
      return (a.candidate?.username || "").localeCompare(
        b.candidate?.username || ""
      );
    };

    matchedCandidates.sort(sortByScoreThenName);
    allGymCandidates.sort(sortByScoreThenName);

    matchedCandidates.forEach((item) => delete item.matchScore);
    allGymCandidates.forEach((item) => delete item.matchScore);

    res.status(200).json({
      success: true,
      eligibleCandidates: matchedCandidates,
      allGymCandidates,
    });

  } catch (error) {
    next(error);
  }
};

export const getMatchDetails = async (req, res, next) => {
    try {

        const currentUser = await User.findById(req.userId);

        const candidate = await User.findById(req.params.candidateId).select("-password");

        if (!candidate) {
            return res.status(404).json({
                success: false,
                message: "Candidate not found",
            });
        }

        const currentUserSchedule = await WorkoutSchedule.find({
            userId: req.userId,
        });

        const candidateSchedule = await WorkoutSchedule.find({
            userId: req.params.candidateId,
        });

        const matchData = calculateMatchScore(
            currentUserSchedule,
            candidateSchedule
        );
        const scheduleToReturn = candidate.showWorkoutTime
          ? candidateSchedule
          : candidateSchedule.map((workout) => ({
              day: workout.day,
              muscleGroups: workout.muscleGroups,
          }));
          const candidateToReturn = candidate.toObject();

          delete candidateToReturn.showWorkoutTime;
          delete candidateToReturn.isMatchAvailable;
          delete candidateToReturn.partnerRequestPermission;

        res.status(200).json({
            success: true,
            matchDetails: {
                candidate: candidateToReturn,
                schedule: scheduleToReturn,

                matchPercentage: `${(matchData.matchScore * 100).toFixed(2)}%`,

                scoreBreakdown: {
                  timeScore: `${(matchData.timeScore * 100).toFixed(2)}%`,
                  dayScore: `${(matchData.dayScore * 100).toFixed(2)}%`,
                  workoutScore: `${(matchData.workoutScore * 100).toFixed(2)}%`,
              },

                matchReasons: [
                    generateTimeReason(matchData.overlapMinutes),
                    generateCommonDaysReason(matchData.commonDays),
                    generateWorkoutReason(matchData.commonWorkoutGroups),
                ],
            },
        });

    } catch (error) {
        next(error);
    }
};