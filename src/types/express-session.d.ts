import 'express-session';

declare module 'express-session' {
    interface SessionData {
        reservationId?: string;
        customerName?: string;
        email?: string;
        tableNumber?: number;
    }
}

export {};
