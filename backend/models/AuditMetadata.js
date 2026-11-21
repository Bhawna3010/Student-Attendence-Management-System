const mongoose = require("mongoose");

const auditMetadataSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
      default: "AUDIT_CHAIN_HEAD",
    },
    lastSequence: {
      type: Number,
      required: true,
      default: 0,
    },
    headHash: {
      type: String,
      required: true,
      default: "0000000000000000000000000000000000000000000000000000000000000000",
    },
    lastEventId: {
      type: String,
      default: null,
    },
    keyVersion: {
      type: String,
      required: true,
      default: "v1",
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

const AuditMetadata = mongoose.model("AuditMetadata", auditMetadataSchema);
module.exports = AuditMetadata;
