
import prisma from "../config/prisma.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { isStrongStaffPassword } from "../services/staff-password-policy.js";
import {
  clearCustomerAuthCookie,
  clearStaffAuthCookie,
  setStaffAuthCookie
} from "../services/auth-cookie.service.js";

// Generate JWT Token
const generateToken = (user) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  return jwt.sign(
    {
      userId: user.id,
      organisationId: user.organisationId,
      role: user.role,
      sessionVersion: user.sessionVersion ?? 0
    },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );
};

// REGISTER
export const register = async (req, res) => {
  try {
    const { name, email, password, organisationName } = req.body;

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      typeof organisationName !== "string" ||
      !name.trim() ||
      !email.trim() ||
      !password ||
      !organisationName.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required"
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address"
      });
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: normalizedEmail }
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await prisma.$transaction(async (tx) => {
      const organisation = await tx.organisation.create({
        data: {
          name: organisationName.trim()
        }
      });

      await tx.organisationSettings.create({
        data: {
          organisationId: organisation.id
        }
      });

      const user = await tx.user.create({
        data: {
          name: name.trim(),
          email: normalizedEmail,
          password: hashedPassword,
          role: "ADMIN",
          organisationId: organisation.id
        }
      });

      return { user, organisation };
    });

    const token = generateToken(result.user);
    clearCustomerAuthCookie(res);
    setStaffAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: "Registration successful",
      user: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        role: result.user.role,
        organisationId: result.organisation.id
      }
    });

  } catch (error) {
    console.error("REGISTER ERROR:", error);

    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "Email already registered"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Registration failed"
    });
  }
};

// LOGIN

export const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please enter your email."
      });
    }

    if (typeof password !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Please enter your password."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: {
        email: normalizedEmail
      },
      include: {
        organisation: {
          select: { status: true }
        }
      }
    });

    if (!user || user.isActive === false || !user.password) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    if (!(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    if (user.organisation?.status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        code: user.organisation?.status === "SUSPENDED"
          ? "ORGANISATION_SUSPENDED"
          : "ORGANISATION_UNAVAILABLE",
        message: "Access to this organisation is unavailable."
      });
    }

    const token = generateToken(user);
    clearCustomerAuthCookie(res);
    setStaffAuthCookie(res, token);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organisationId: user.organisationId
      }
    });

  } catch (error) {
    console.error("Staff login failed:", {
      name: error?.name,
      code: error?.code,
      message: error?.message,
    });

    return res.status(500).json({
      success: false,
      message: "Login failed. Please try again later."
    });
  }
};

export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      typeof confirmPassword !== "string" ||
      !currentPassword ||
      !newPassword ||
      !confirmPassword
    ) {
      return res.status(400).json({
        success: false,
        message: "Current password, new password, and confirmation are required."
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "New password and confirmation do not match."
      });
    }

    if (!isStrongStaffPassword(newPassword)) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 12 characters, use at least 3 character types, and fit bcrypt's 72-byte limit."
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: req.user.userId,
        organisationId: req.user.organisationId
      },
      select: {
        id: true,
        role: true,
        organisationId: true,
        password: true,
        sessionVersion: true
      }
    });

    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect."
      });
    }

    if (await bcrypt.compare(newPassword, user.password)) {
      return res.status(400).json({
        success: false,
        message: "Choose a new password you have not used before."
      });
    }

    const password = await bcrypt.hash(newPassword, 12);
    const sessionVersion = user.sessionVersion + 1;
    const update = await prisma.user.updateMany({
      where: {
        id: user.id,
        organisationId: user.organisationId,
        password: user.password,
        sessionVersion: user.sessionVersion
      },
      data: { password, sessionVersion }
    });

    if (update.count !== 1) {
      return res.status(409).json({
        success: false,
        message: "Your password was changed in another session. Sign in again and retry."
      });
    }

    const token = generateToken({ ...user, password, sessionVersion });
    clearCustomerAuthCookie(res);
    setStaffAuthCookie(res, token);
    return res.status(200).json({
      success: true,
      message: "Password changed successfully. Other active sessions have been signed out."
    });
  } catch (error) {
    console.error("Staff password change failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to change your password. Please try again."
    });
  }
};

export const logout = async (req, res) => {
  clearStaffAuthCookie(res);
  clearCustomerAuthCookie(res);
  return res.status(200).json({
    success: true,
    message: "You have been signed out."
  });
};
