
import { Router, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';

import { OrderModel } from '../models/Order.ts';
import { ReservationModel } from '../models/Reservation.ts';
import { Drink } from '../models/Drinks.ts';

const router = Router();

// Validate reservation details
async function findReservation(email: unknown, reservationCode: unknown, tableNumber: unknown) {
    const normalizedEmail = String(email ?? '').trim().toLowerCase();
    const normalizedCode = String(reservationCode ?? '').trim().toUpperCase();
    const parsedTableNumber = Number(tableNumber);

    if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        !/^RDM-[A-F0-9]{6}$/.test(normalizedCode) ||
        !Number.isInteger(parsedTableNumber) ||
        parsedTableNumber < 1 ||
        parsedTableNumber > 10
    ) {
        return null;
    }

    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Madrid',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());

    const reservation = await ReservationModel.findOne({
        email: normalizedEmail,
        reservationCode: normalizedCode,
        date: today,
        status: 'confirmed'
    });

    if (!reservation) {
        return null;
    }

    return {
        reservation,
        tableNumber: parsedTableNumber
    };
}

function calculateTotal(items: { unitPrice: number; quantity: number }[]): number {
    const totalCents = items.reduce(
        (total, item) => total + Math.round(item.unitPrice * 100) * item.quantity,
        0
    );

    return totalCents / 100;
}

// Generate unique order number
async function generateOrderNumber(): Promise<string> {
    let orderNumber = '';

    do {
        orderNumber = `RDM-ORD-${randomBytes(3).toString('hex').toUpperCase()}`;
    } while (await OrderModel.exists({ orderNumber }));

    return orderNumber;
}

// GET ACTIVE ORDER
router.get('/active', async (req: Request, res: Response) => {
    try {
        const access = await findReservation(
            req.query.email,
            req.query.reservationCode,
            req.query.tableNumber
        );

        if (!access) {
            return res.status(401).json({ message: 'Reservation not found or invalid access' });
        }

        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        return res.status(200).json({ order });
    } catch (error) {
        console.error('Error retrieving active order:', error);
        return res.status(500).json({ message: 'Could not retrieve the active order' });
    }
});

// ADD DRINK
router.post('/items', async (req: Request, res: Response) => {
    try {
        const { email, reservationCode, tableNumber, drinkId, quantity } = req.body;

        const access = await findReservation(email, reservationCode, tableNumber);

        if (!access) {
            return res.status(401).json({ message: 'Reservation not found or invalid access' });
        }

        if (
            typeof drinkId !== 'string' ||
            drinkId.trim() === '' ||
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 20
        ) {
            return res.status(400).json({ message: 'Invalid drink or quantity' });
        }

        const drink = await Drink.findOne({ idDrink: drinkId.trim() });

        if (!drink) {
            return res.status(404).json({ message: 'Drink not found' });
        }

        let order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        if (!order) {
            const orderNumber = await generateOrderNumber();

            order = new OrderModel({
                orderNumber,
                reservationId: access.reservation._id,
                reservationCode: access.reservation.reservationCode,
                tableNumber: access.tableNumber,
                items: [],
                total: 0,
                status: 'open',
                paymentStatus: 'unpaid'
            });
        }

        const existingItem = order.items.find(item => item.drinkId === drink.idDrink);

        if (existingItem) {
            existingItem.quantity += quantity;
            existingItem.subtotal = Math.round(drink.price * 100) * existingItem.quantity / 100;
        } else {
            const unitPrice = Math.round(drink.price * 100) / 100;

            order.items.push({
                drinkId: drink.idDrink,
                name: drink.strDrink,
                quantity,
                unitPrice,
                subtotal: Math.round(unitPrice * 100) * quantity / 100
            });
        }

        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Drink added successfully',
            order
        });
    } catch (error) {
        console.error('Error adding drink:', error);
        return res.status(500).json({ message: 'Could not add the drink' });
    }
});

// UPDATE DRINK QUANTITY
router.patch('/items/:drinkId', async (req: Request, res: Response) => {
    try {
        const { email, reservationCode, tableNumber, quantity } = req.body;
        const { drinkId } = req.params;

        const access = await findReservation(email, reservationCode, tableNumber);

        if (!access) {
            return res.status(401).json({ message: 'Reservation not found or invalid access' });
        }

        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            return res.status(400).json({ message: 'Invalid quantity' });
        }

        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        if (!order) {
            return res.status(404).json({ message: 'No active order found' });
        }

        const item = order.items.find(item => item.drinkId === drinkId);

        if (!item) {
            return res.status(404).json({ message: 'Drink not found in the order' });
        }

        item.quantity = quantity;
        item.subtotal = Math.round(item.unitPrice * 100) * quantity / 100;

        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Quantity updated successfully',
            order
        });
    } catch (error) {
        console.error('Error updating drink quantity:', error);
        return res.status(500).json({ message: 'Could not update the quantity' });
    }
});

// REMOVE DRINK
router.delete('/items/:drinkId', async (req: Request, res: Response) => {
    try {
        const { email, reservationCode, tableNumber } = req.body;
        const { drinkId } = req.params;

        const access = await findReservation(email, reservationCode, tableNumber);

        if (!access) {
            return res.status(401).json({ message: 'Reservation not found or invalid access' });
        }

        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        if (!order) {
            return res.status(404).json({ message: 'No active order found' });
        }

        const itemIndex = order.items.findIndex(item => item.drinkId === drinkId);

        if (itemIndex === -1) {
            return res.status(404).json({ message: 'Drink not found in the order' });
        }

        order.items.splice(itemIndex, 1);
        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Drink removed successfully',
            order
        });
    } catch (error) {
        console.error('Error removing drink:', error);
        return res.status(500).json({ message: 'Could not remove the drink' });
    }
});

export default router;
