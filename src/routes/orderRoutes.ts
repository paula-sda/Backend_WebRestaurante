
import { Router, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';

import { OrderModel } from '../models/Order.ts';
import { ReservationModel } from '../models/Reservation.ts';
import { Drink } from '../models/Drinks.ts';

const router = Router();


// Validar los datos de acceso a la reserva
async function findReservation(req: Request) {
    const { reservationId, tableNumber } = req.session;
    if (!reservationId || !tableNumber) return null;

    // Obtener la fecha actual
    const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Madrid',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());

    // Buscar las reservas confirmadas del cliente para hoy
    const reservation = await ReservationModel.findOne({
        _id: reservationId,
        date: today,
        status: 'confirmed'
    });

    return reservation ? { reservation, tableNumber } : null;
}


// Calcular el importe total del pedido
function calculateTotal(
    items: { unitPrice: number; quantity: number }[]
): number {
    const totalCents = items.reduce(
        (total, item) => total + Math.round(item.unitPrice * 100) * item.quantity,
        0
    );

    return totalCents / 100;
}


// Generar un número de pedido único
async function generateOrderNumber(): Promise<string> {
    let orderNumber = '';

    do {
        orderNumber = `RDM-ORD-${randomBytes(3).toString('hex').toUpperCase()}`;
    } while (await OrderModel.exists({ orderNumber }));

    return orderNumber;
}


// CONSULTAR PEDIDO ACTIVO
router.get('/active', async (req: Request, res: Response) => {
    try {
        const access = await findReservation(req);

        if (!access) {
            return res.status(401).json({
                message: 'Reservation not found or invalid access'
            });
        }

        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        return res.status(200).json({ order });

    } catch (error) {
        console.error('Error retrieving active order:', error);

        return res.status(500).json({
            message: 'Could not retrieve the active order'
        });
    }
});


// AÑADIR BEBIDA
router.post('/items', async (req: Request, res: Response) => {
    try {
        const { drinkId, quantity } = req.body;
        const access = await findReservation(req);

        if (!access) {
            return res.status(401).json({
                message: 'Reservation not found or invalid access'
            });
        }

        // Validar bebida y cantidad
        if (
            typeof drinkId !== 'string' ||
            drinkId.trim() === '' ||
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 20
        ) {
            return res.status(400).json({
                message: 'Invalid drink or quantity'
            });
        }

        // Buscar la bebida en MongoDB
        const drink = await Drink.findOne({
            idDrink: drinkId.trim()
        });

        if (!drink) {
            return res.status(404).json({
                message: 'Drink not found'
            });
        }

        // Buscar el pedido abierto de la reserva
        let order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        // Si no existe, crear uno nuevo
        if (!order) {
            const orderNumber = await generateOrderNumber();

            order = new OrderModel({
                orderNumber,
                reservationId: access.reservation._id,
                tableNumber: access.tableNumber,
                items: [],
                total: 0,
                status: 'open',
                paymentStatus: 'unpaid'
            });
        }

        // Comprobar si la bebida ya está en el pedido
        const existingItem = order.items.find(
            item => item.drinkId === drink.idDrink
        );

        if (existingItem) {
            existingItem.quantity += quantity;

            existingItem.subtotal =
                Math.round(drink.price * 100) *
                existingItem.quantity / 100;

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

        // Actualizar el total
        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Drink added successfully',
            order
        });

    } catch (error) {
        console.error('Error adding drink:', error);

        return res.status(500).json({
            message: 'Could not add the drink'
        });
    }
});


// MODIFICAR CANTIDAD DE UNA BEBIDA
router.patch('/items/:drinkId', async (req: Request, res: Response) => {
    try {
        const { quantity } = req.body;

        const { drinkId } = req.params;

        const access = await findReservation(req);

        if (!access) {
            return res.status(401).json({
                message: 'Reservation not found or invalid access'
            });
        }

        // Validar cantidad
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
            return res.status(400).json({
                message: 'Invalid quantity'
            });
        }

        // Buscar pedido abierto
        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        if (!order) {
            return res.status(404).json({
                message: 'No active order found'
            });
        }

        // Buscar bebida dentro del pedido
        const item = order.items.find(
            item => item.drinkId === drinkId
        );

        if (!item) {
            return res.status(404).json({
                message: 'Drink not found in the order'
            });
        }

        // Actualizar cantidad y subtotal
        item.quantity = quantity;
        item.subtotal =
            Math.round(item.unitPrice * 100) * quantity / 100;

        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Quantity updated successfully',
            order
        });

    } catch (error) {
        console.error('Error updating drink quantity:', error);

        return res.status(500).json({
            message: 'Could not update the quantity'
        });
    }
});


// ELIMINAR BEBIDA
router.delete('/items/:drinkId', async (req: Request, res: Response) => {
    try {
        const { drinkId } = req.params;
        const access = await findReservation(req);

        if (!access) {
            return res.status(401).json({
                message: 'Reservation not found or invalid access'
            });
        }

        // Buscar pedido abierto
        const order = await OrderModel.findOne({
            reservationId: access.reservation._id,
            status: 'open',
            paymentStatus: 'unpaid'
        });

        if (!order) {
            return res.status(404).json({
                message: 'No active order found'
            });
        }

        // Buscar bebida dentro del pedido
        const itemIndex = order.items.findIndex(
            item => item.drinkId === drinkId
        );

        if (itemIndex === -1) {
            return res.status(404).json({
                message: 'Drink not found in the order'
            });
        }

        // Eliminar bebida y recalcular total
        order.items.splice(itemIndex, 1);
        order.total = calculateTotal(order.items);

        await order.save();

        return res.status(200).json({
            message: 'Drink removed successfully',
            order
        });

    } catch (error) {
        console.error('Error removing drink:', error);

        return res.status(500).json({
            message: 'Could not remove the drink'
        });
    }
});

export default router;
