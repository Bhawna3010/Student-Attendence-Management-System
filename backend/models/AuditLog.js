const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    sequence: {
      type: Number,
      required: true,
      unique: true,
      index: true,
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
      enum: ["admin", "teacher", "student", "parent", "anonymous", "system"],
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    entityId: {
      type: String,
      default: null,
      index: true,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    requestId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    previousHash: {
      type: String,
      required: true,
      trim: true,
    },
    hash: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    keyVersion: {
      type: String,
      required: true,
      default: "v1",
      trim: true,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

// High-performance query indexes
auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ action: 1, timestamp: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, timestamp: -1 });
auditLogSchema.index({ actorUserId: 1, timestamp: -1 });

// Application-level immutability enforcement
auditLogSchema.pre("updateOne", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be updated.");
});
auditLogSchema.pre("updateMany", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be updated.");
});
auditLogSchema.pre("findOneAndUpdate", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be updated.");
});
auditLogSchema.pre("deleteOne", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be deleted.");
});
auditLogSchema.pre("deleteMany", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be deleted.");
});
auditLogSchema.pre("findOneAndDelete", function () {
  throw new Error("AuditLog records are strictly immutable and cannot be deleted.");
});

const AuditLog = mongoose.model("AuditLog", auditLogSchema);
module.exports = AuditLog;
