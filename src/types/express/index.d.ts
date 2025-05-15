import { IUser } from '../../models/user.model';

declare global {
  namespace Express {
    interface Request {
      user: {
        _id: string;
        role: string;
        // Add other user properties as needed
      };
      token?: string;
    }
  }
} 