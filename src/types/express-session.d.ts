import 'express-session';

declare module 'express-session' {
    interface SessionData {
        reservationId?: string;
        customerName?: string;
        email?: string;
        tableNumber?: number;
        reservationDraft?: {
            date?: string;
            hour?: string;
            persons?: number;
            name?: string;
            email?: string;
            phone?: string;
            updatedAt: string;
        };
    }
}

export {};
