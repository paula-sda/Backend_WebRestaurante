
import mongoose, { Schema, Types } from 'mongoose';

export interface OrderItem {
    drinkId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
}

export interface Order {
    orderNumber: string;
    reservationId: Types.ObjectId;
    reservationCode: string;
    tableNumber: number;
    items: OrderItem[];
    total: number;
    status: 'open' | 'closed' | 'cancelled';
    paymentStatus: 'unpaid' | 'paid';
}

const orderItemSchema = new Schema<OrderItem>({
    drinkId: {
        type: String,
        required: true
    },
    name: {
        type: String,
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 1
    },
    unitPrice: {
        type: Number,
        required: true,
        min: 0
    },
    subtotal: {
        type: Number,
        required: true,
        min: 0
    }
}, { _id: false });

const orderSchema = new Schema<Order>({
    orderNumber: {
        type: String,
        required: true,
        unique: true
    },
    reservationId: {
        type: Schema.Types.ObjectId,
        ref: 'Reservation',
        required: true
    },
    reservationCode: {
        type: String,
        required: true
    },
    tableNumber: {
        type: Number,
        required: true,
        min: 1,
        max: 10
    },
    items: {
        type: [orderItemSchema],
        default: []
    },
    total: {
        type: Number,
        required: true,
        min: 0
    },
    status: {
        type: String,
        enum: ['open', 'closed', 'cancelled'],
        default: 'open'
    },
    paymentStatus: {
        type: String,
        enum: ['unpaid', 'paid'],
        default: 'unpaid'
    }
}, {
    timestamps: true
});

export const OrderModel = mongoose.model<Order>('Order', orderSchema);
