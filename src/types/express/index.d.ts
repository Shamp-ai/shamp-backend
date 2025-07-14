import { IUser } from '../../models/user.model';

declare global {
  namespace Express {
    interface Request {
      user: {
        _id: string;
        role?: string;
        invitedBy?: any;
        // Add other user properties as needed
      };
      token?: string;
    }
  }
} 