
import mongoose, { Schema } from 'mongoose';

export interface DrinkIngredient {
    name: string;
    image: string;
}

export interface DrinkData {
    idDrink: string;
    strDrink: string;
    strAlcoholic: string;
    strDrinkThumb: string;
    price: number;
    ingredients: DrinkIngredient[];
    local: boolean;
}

const drinkIngredientSchema = new Schema<DrinkIngredient>(
    {
        name: {
            type: String,
            required: true
        },
        image: {
            type: String,
            required: true
        }
    },
    { _id: false }
);

const drinkSchema = new Schema<DrinkData>(
    {
        idDrink: {
            type: String,
            required: true,
            unique: true
        },
        strDrink: {
            type: String,
            required: true
        },
        strAlcoholic: {
            type: String,
            required: true
        },
        strDrinkThumb: {
            type: String,
            required: true
        },
        price: {
            type: Number,
            required: true
        },
        ingredients: {
            type: [drinkIngredientSchema],
            default: []
        },
        local: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

export const Drink = mongoose.model<DrinkData>('Drink', drinkSchema);
