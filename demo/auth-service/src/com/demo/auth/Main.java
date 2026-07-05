package com.demo.auth;

import com.demo.auth.api.AuthController;
import com.demo.auth.service.TokenService;
import com.demo.auth.service.UserService;

public class Main {
    public static void main(String[] args) {
        UserService users = new UserService();
        TokenService tokens = new TokenService();
        AuthController controller = new AuthController(users, tokens);
        controller.start(8081);
    }
}
