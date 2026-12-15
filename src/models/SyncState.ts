
import mongoose, { Schema } from 'mongoose';

export interface SyncStateData {
    name: string;
    lastCheckedAt: Date | null;
}

const syncStateSchema = new Schema<SyncStateData>({
    name: {
        type: String,
        required: true,
        unique: true
    },
    lastCheckedAt: {
        type: Date,
        default: null
    }
});

export const SyncState = mongoose.model<SyncStateData>('SyncState', syncStateSchema);
