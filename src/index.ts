import express, { type Express} from 'express';
import session from 'express-session';
import { randomBytes } from 'node:crypto';
import { connectDb } from './config/db.ts';
import cors from 'cors';
import drinkRoutes, { syncDrinksAtStartup } from './routes/drinkRoutes.ts';
import reservationRoutes from './routes/reservationRoutes.ts';
import orderRoutes from './routes/orderRoutes.ts';

const app: Express = express();
app.use(cors({
    origin: 'http://localhost:4200',
    credentials: true
}));

app.use(express.json());
const sessionSecret = process.env.SESSION_SECRET;

if (process.env.NODE_ENV === 'production' && !sessionSecret) {
    throw new Error('SESSION_SECRET must be configured in production');
}

app.use(session({
    name: 'restaurant.sid',
    secret: sessionSecret ?? randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 8 * 60 * 60 * 1000
    }
}));

app.use('/api/drinks', drinkRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/orders', orderRoutes);
const PORT = 3000;

async function startServer() {
    try {
        await connectDb();

        app.listen(PORT, () => {
            console.log(`Servidor escuchando en el puerto ${PORT}`);
            void syncDrinksAtStartup();
        });

    } catch (error) {
        console.error('No se pudo iniciar el servidor');
        process.exit(1);
    }
}
startServer();
